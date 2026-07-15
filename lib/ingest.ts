import { chunkFiles } from "@/lib/chunker";
import { embedBatch } from "@/lib/embeddings";
import { fetchRepoFiles, parseRepoUrl } from "@/lib/github";
import { createLogger } from "@/lib/logger";
import { storeChunks, upsertRepo } from "@/lib/vector-store";
import type { IngestStatus } from "@/lib/types";

const logger = createLogger("ingest");

/** In-memory registry of ingestion jobs, keyed by canonical repo URL. */
const jobs = new Map<string, IngestStatus>();

const RUNNING_PHASES: ReadonlySet<IngestStatus["phase"]> = new Set([
  "fetching",
  "chunking",
  "embedding",
  "storing",
]);

/** Normalizes any accepted GitHub URL form to `https://github.com/owner/repo`. */
export function canonicalRepoUrl(input: string): string {
  const { owner, repo } = parseRepoUrl(input);
  return `https://github.com/${owner}/${repo}`;
}

/** Current status of a repo's ingestion job (idle if none has run). */
export function getIngestStatus(repoUrl: string): IngestStatus {
  return (
    jobs.get(repoUrl) ?? {
      phase: "idle",
      fileCount: 0,
      chunkCount: 0,
      embeddedCount: 0,
    }
  );
}

async function runIngest(repoUrl: string): Promise<void> {
  const status: IngestStatus = {
    phase: "fetching",
    fileCount: 0,
    chunkCount: 0,
    embeddedCount: 0,
  };
  jobs.set(repoUrl, status);

  try {
    const files = await fetchRepoFiles(repoUrl);
    status.fileCount = files.length;

    status.phase = "chunking";
    const chunks = chunkFiles(files);
    status.chunkCount = chunks.length;

    status.phase = "embedding";
    const embeddings = await embedBatch(
      chunks.map((chunk) => `${chunk.filePath}\n${chunk.content}`),
      (embedded) => {
        status.embeddedCount = embedded;
      },
    );

    status.phase = "storing";
    await storeChunks(chunks, embeddings, repoUrl);
    await upsertRepo(repoUrl, files.length, chunks.length);

    status.phase = "done";
    logger.info(`ingested ${repoUrl}: ${files.length} files, ${chunks.length} chunks`);
  } catch (error) {
    status.phase = "error";
    status.error = error instanceof Error ? error.message : String(error);
    logger.error(`ingestion failed for ${repoUrl}`, error);
  }
}

/**
 * Starts ingesting a repo in the background if no job is already running for
 * it, and returns the current status. Progress is polled via getIngestStatus.
 */
export function startIngest(repoUrl: string): IngestStatus {
  const current = jobs.get(repoUrl);
  if (current && RUNNING_PHASES.has(current.phase)) {
    return current;
  }
  void runIngest(repoUrl);
  return getIngestStatus(repoUrl);
}
