import type { Chunk, RepoFile } from "@/lib/types";

/** Tuning knobs for the chunking algorithm. */
export interface ChunkOptions {
  /** Soft maximum chunk size in characters (~500 tokens). */
  maxChars?: number;
  /** Approximate number of trailing characters repeated at the start of the next chunk. */
  overlapChars?: number;
}

const DEFAULT_MAX_CHARS = 2000;
const DEFAULT_OVERLAP_CHARS = 200;

/** Lines that begin a new logical unit — preferred places to start a chunk. */
const BOUNDARY_PATTERN =
  /^\s*(export\s+)?(default\s+)?(async\s+)?(function|class|interface|type|const|def|func|fn|impl|pub|public|private|protected|module|package)\b/;

/**
 * Splits one file into overlapping chunks, preferring to cut at blank lines
 * or declaration boundaries so chunks align with logical units of code.
 * Line numbers are 1-indexed and inclusive.
 */
export function chunkFile(
  filePath: string,
  content: string,
  options?: ChunkOptions,
): Chunk[] {
  const maxChars = options?.maxChars ?? DEFAULT_MAX_CHARS;
  const overlapChars = options?.overlapChars ?? DEFAULT_OVERLAP_CHARS;

  if (content.trim().length === 0) return [];

  const lines = content.split("\n");
  const chunks: Chunk[] = [];
  let start = 0;

  while (start < lines.length) {
    // Grow the chunk line by line until it would exceed maxChars.
    let end = start;
    let size = lines[start].length + 1;
    while (end + 1 < lines.length && size + lines[end + 1].length + 1 <= maxChars) {
      end += 1;
      size += lines[end].length + 1;
    }

    // If we stopped before the end of the file, back up to a natural boundary
    // (blank line, or a line that starts a new declaration) so we don't cut
    // mid-function. Only search the tail half of the chunk to keep chunks dense.
    if (end + 1 < lines.length) {
      const searchFloor = start + Math.floor((end - start) / 2);
      for (let i = end; i > searchFloor; i -= 1) {
        if (lines[i].trim() === "") {
          end = i - 1;
          break;
        }
        if (BOUNDARY_PATTERN.test(lines[i])) {
          end = i - 1;
          break;
        }
      }
    }

    // Never end a chunk on blank lines — they add no content and skew line ranges.
    while (end > start && lines[end].trim() === "") end -= 1;

    // Guard against pathological single lines longer than maxChars.
    if (end < start) end = start;

    const chunkLines = lines.slice(start, end + 1);
    const text = chunkLines.join("\n");
    if (text.trim().length > 0) {
      chunks.push({
        filePath,
        startLine: start + 1,
        endLine: end + 1,
        content: text,
      });
    }

    if (end + 1 >= lines.length) break;

    // Start the next chunk far enough back to reproduce ~overlapChars of context,
    // but always make forward progress.
    let nextStart = end + 1;
    let overlap = 0;
    while (nextStart - 1 > start && overlap + lines[nextStart - 1].length + 1 <= overlapChars) {
      nextStart -= 1;
      overlap += lines[nextStart].length + 1;
    }
    start = Math.max(nextStart, start + 1);
  }

  return chunks;
}

/** Chunks a whole set of repository files. */
export function chunkFiles(files: RepoFile[], options?: ChunkOptions): Chunk[] {
  return files.flatMap((file) => chunkFile(file.filePath, file.content, options));
}
