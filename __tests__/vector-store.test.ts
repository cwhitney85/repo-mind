import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EMBEDDING_DIM } from "@/lib/embeddings";
import {
  closeDb,
  deleteRepo,
  getRepo,
  search,
  storeChunks,
  upsertRepo,
} from "@/lib/vector-store";
import type { Chunk } from "@/lib/types";

const TEST_DB_DIR = path.join(fileURLToPath(new URL(".", import.meta.url)), ".tmp-db");
const TEST_DB_PATH = path.join(TEST_DB_DIR, "test.db");

const REPO = "https://github.com/octocat/hello-world";
const OTHER_REPO = "https://github.com/octocat/other";

/** Unit vector with a 1 at the given index — orthogonal to any other index. */
function unitVector(index: number): Float32Array {
  const v = new Float32Array(EMBEDDING_DIM);
  v[index] = 1;
  return v;
}

function makeChunk(filePath: string, content: string): Chunk {
  return { filePath, startLine: 1, endLine: 5, content };
}

beforeAll(() => {
  process.env.DATABASE_PATH = TEST_DB_PATH;
});

afterAll(() => {
  closeDb();
  fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
});

describe("vector-store", () => {
  it("stores chunks and retrieves them by similarity, highest first", async () => {
    const chunks = [
      makeChunk("a.ts", "alpha content"),
      makeChunk("b.ts", "beta content"),
      makeChunk("c.ts", "gamma content"),
    ];
    await storeChunks(chunks, [unitVector(0), unitVector(1), unitVector(2)], REPO);

    const results = await search(unitVector(1), REPO, 3);
    expect(results).toHaveLength(3);
    expect(results[0].filePath).toBe("b.ts");
    expect(results[0].score).toBeCloseTo(1, 5);
    expect(results[1].score).toBeCloseTo(0, 5);
    expect(results[0].content).toBe("beta content");
    expect(results[0].repoUrl).toBe(REPO);
  });

  it("respects topK", async () => {
    const results = await search(unitVector(0), REPO, 2);
    expect(results).toHaveLength(2);
  });

  it("does not return chunks from other repos", async () => {
    await storeChunks([makeChunk("other.ts", "other")], [unitVector(0)], OTHER_REPO);
    const results = await search(unitVector(0), REPO, 10);
    expect(results.every((chunk) => chunk.repoUrl === REPO)).toBe(true);
  });

  it("replaces existing chunks when a repo is re-ingested", async () => {
    await storeChunks([makeChunk("new.ts", "fresh")], [unitVector(3)], REPO);
    const results = await search(unitVector(3), REPO, 10);
    expect(results).toHaveLength(1);
    expect(results[0].filePath).toBe("new.ts");
  });

  it("rejects mismatched chunk/embedding counts", async () => {
    await expect(storeChunks([makeChunk("x.ts", "x")], [], REPO)).rejects.toThrow(
      /mismatch/,
    );
  });

  it("rejects embeddings with the wrong dimension", async () => {
    await expect(
      storeChunks([makeChunk("x.ts", "x")], [new Float32Array(3)], REPO),
    ).rejects.toThrow(/dimension/);
  });

  it("upserts and fetches repo metadata", async () => {
    await upsertRepo(REPO, 10, 42);
    const first = await getRepo(REPO);
    expect(first).not.toBeNull();
    expect(first?.fileCount).toBe(10);
    expect(first?.chunkCount).toBe(42);

    await upsertRepo(REPO, 11, 50);
    const second = await getRepo(REPO);
    expect(second?.fileCount).toBe(11);
    expect(second?.chunkCount).toBe(50);
  });

  it("returns null for unknown repos", async () => {
    expect(await getRepo("https://github.com/nobody/nothing")).toBeNull();
  });

  it("deletes a repo's chunks and metadata", async () => {
    await deleteRepo(REPO);
    expect(await getRepo(REPO)).toBeNull();
    expect(await search(unitVector(3), REPO, 10)).toHaveLength(0);
  });
});
