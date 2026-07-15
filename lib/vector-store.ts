import fs from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";

import { EMBEDDING_DIM } from "@/lib/embeddings";
import { createLogger } from "@/lib/logger";
import type { Chunk, RepoRecord, ScoredChunk } from "@/lib/types";

const logger = createLogger("vector-store");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_url TEXT NOT NULL,
  file_path TEXT NOT NULL,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chunks_repo_url ON chunks (repo_url);

CREATE TABLE IF NOT EXISTS repos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT UNIQUE NOT NULL,
  ingested_at TEXT NOT NULL,
  file_count INTEGER NOT NULL,
  chunk_count INTEGER NOT NULL
);
`;

interface ChunkRow {
  id: number;
  repo_url: string;
  file_path: string;
  start_line: number;
  end_line: number;
  content: string;
  embedding: Buffer;
}

interface RepoRow {
  id: number;
  url: string;
  ingested_at: string;
  file_count: number;
  chunk_count: number;
}

let db: Database.Database | null = null;

/** Opens (and initializes) the SQLite database. Reused across calls. */
export function getDb(): Database.Database {
  if (db === null) {
    const dbPath = process.env.DATABASE_PATH ?? "./data/repo-mind.db";
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new Database(dbPath);
    db.pragma("journal_mode = WAL");
    db.exec(SCHEMA);
    logger.info(`opened database at ${dbPath}`);
  }
  return db;
}

/** Closes the database. Intended for tests. */
export function closeDb(): void {
  db?.close();
  db = null;
}

function embeddingToBuffer(embedding: Float32Array): Buffer {
  return Buffer.from(embedding.buffer, embedding.byteOffset, embedding.byteLength);
}

function bufferToEmbedding(buffer: Buffer): Float32Array {
  return new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);
}

/** Dot product — equal to cosine similarity because embeddings are normalized. */
function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

/**
 * Stores chunks and their embeddings for a repo, replacing any previous
 * ingestion of the same repo. Runs in a single transaction.
 */
export async function storeChunks(
  chunks: Chunk[],
  embeddings: Float32Array[],
  repoUrl: string,
): Promise<void> {
  if (chunks.length !== embeddings.length) {
    throw new Error(
      `chunk/embedding count mismatch: ${chunks.length} chunks, ${embeddings.length} embeddings`,
    );
  }
  const database = getDb();
  const insert = database.prepare(
    `INSERT INTO chunks (repo_url, file_path, start_line, end_line, content, embedding)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const replaceAll = database.transaction(() => {
    database.prepare("DELETE FROM chunks WHERE repo_url = ?").run(repoUrl);
    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i];
      const embedding = embeddings[i];
      if (embedding.length !== EMBEDDING_DIM) {
        throw new Error(`unexpected embedding dimension ${embedding.length}`);
      }
      insert.run(
        repoUrl,
        chunk.filePath,
        chunk.startLine,
        chunk.endLine,
        chunk.content,
        embeddingToBuffer(embedding),
      );
    }
  });
  replaceAll();
  logger.info(`stored ${chunks.length} chunks for ${repoUrl}`);
}

/** Returns the topK most similar chunks for a repo, highest score first. */
export async function search(
  queryEmbedding: Float32Array,
  repoUrl: string,
  topK: number = 8,
): Promise<ScoredChunk[]> {
  const database = getDb();
  const rows = database
    .prepare("SELECT * FROM chunks WHERE repo_url = ?")
    .all(repoUrl) as ChunkRow[];

  const scored: ScoredChunk[] = rows.map((row) => ({
    id: row.id,
    repoUrl: row.repo_url,
    filePath: row.file_path,
    startLine: row.start_line,
    endLine: row.end_line,
    content: row.content,
    score: dot(queryEmbedding, bufferToEmbedding(row.embedding)),
  }));

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

/** Records (or refreshes) repo-level ingestion metadata. */
export async function upsertRepo(
  url: string,
  fileCount: number,
  chunkCount: number,
): Promise<void> {
  getDb()
    .prepare(
      `INSERT INTO repos (url, ingested_at, file_count, chunk_count)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(url) DO UPDATE SET
         ingested_at = excluded.ingested_at,
         file_count = excluded.file_count,
         chunk_count = excluded.chunk_count`,
    )
    .run(url, new Date().toISOString(), fileCount, chunkCount);
}

/** Fetches ingestion metadata for a repo, or null if never ingested. */
export async function getRepo(url: string): Promise<RepoRecord | null> {
  const row = getDb().prepare("SELECT * FROM repos WHERE url = ?").get(url) as
    | RepoRow
    | undefined;
  if (row === undefined) return null;
  return {
    id: row.id,
    url: row.url,
    ingestedAt: row.ingested_at,
    fileCount: row.file_count,
    chunkCount: row.chunk_count,
  };
}

/** Deletes all data for a repo (chunks and metadata). */
export async function deleteRepo(url: string): Promise<void> {
  const database = getDb();
  const wipe = database.transaction(() => {
    database.prepare("DELETE FROM chunks WHERE repo_url = ?").run(url);
    database.prepare("DELETE FROM repos WHERE url = ?").run(url);
  });
  wipe();
}
