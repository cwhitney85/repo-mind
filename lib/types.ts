/** A source file fetched from a GitHub repository. */
export interface RepoFile {
  filePath: string;
  content: string;
  language: string;
}

/** A contiguous slice of a source file, ready for embedding. */
export interface Chunk {
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
}

/** A chunk retrieved from the vector store, with its similarity score. */
export interface ScoredChunk extends Chunk {
  id: number;
  repoUrl: string;
  score: number;
}

/** A single message in a chat conversation. */
export interface Message {
  role: "user" | "assistant";
  content: string;
}

/** Metadata about an ingested repository. */
export interface RepoRecord {
  id: number;
  url: string;
  ingestedAt: string;
  fileCount: number;
  chunkCount: number;
}

/** Ingestion progress states, reported by the status endpoint. */
export type IngestPhase =
  | "idle"
  | "fetching"
  | "chunking"
  | "embedding"
  | "storing"
  | "done"
  | "error";

/** Snapshot of an in-flight (or finished) ingestion job. */
export interface IngestStatus {
  phase: IngestPhase;
  fileCount: number;
  chunkCount: number;
  embeddedCount: number;
  error?: string;
}

/** Uniform envelope for all JSON API responses. */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/** A cited source returned alongside a chat answer. */
export interface Citation {
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  score: number;
}

/** Newline-delimited JSON events streamed by the chat endpoint. */
export type ChatStreamEvent =
  | { type: "sources"; sources: Citation[] }
  | { type: "delta"; text: string }
  | { type: "error"; error: string }
  | { type: "done" };
