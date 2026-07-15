import { describe, expect, it } from "vitest";

import { chunkFile, chunkFiles } from "@/lib/chunker";

const FILE = "src/example.ts";

function makeLines(count: number, width: number = 40): string {
  return Array.from({ length: count }, (_, i) => `line ${i + 1} ${"x".repeat(width)}`).join(
    "\n",
  );
}

describe("chunkFile", () => {
  it("returns no chunks for empty or whitespace-only content", () => {
    expect(chunkFile(FILE, "")).toEqual([]);
    expect(chunkFile(FILE, "  \n\n  ")).toEqual([]);
  });

  it("returns a single chunk for content under the size limit", () => {
    const content = "const a = 1;\nconst b = 2;";
    const chunks = chunkFile(FILE, content);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toEqual({
      filePath: FILE,
      startLine: 1,
      endLine: 2,
      content,
    });
  });

  it("splits large content into multiple chunks within the size limit", () => {
    const content = makeLines(200);
    const chunks = chunkFile(FILE, content, { maxChars: 500, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(500);
      expect(chunk.startLine).toBeLessThanOrEqual(chunk.endLine);
    }
  });

  it("overlaps consecutive chunks", () => {
    const content = makeLines(200);
    const chunks = chunkFile(FILE, content, { maxChars: 500, overlapChars: 100 });
    for (let i = 1; i < chunks.length; i += 1) {
      expect(chunks[i].startLine).toBeLessThanOrEqual(chunks[i - 1].endLine);
    }
  });

  it("covers every line of the file", () => {
    const lines = makeLines(150).split("\n");
    const chunks = chunkFile(FILE, lines.join("\n"), { maxChars: 400, overlapChars: 80 });
    const covered = new Set<number>();
    for (const chunk of chunks) {
      for (let line = chunk.startLine; line <= chunk.endLine; line += 1) {
        covered.add(line);
      }
    }
    for (let line = 1; line <= lines.length; line += 1) {
      expect(covered.has(line)).toBe(true);
    }
  });

  it("chunk content matches the recorded line range", () => {
    const content = makeLines(120);
    const lines = content.split("\n");
    const chunks = chunkFile(FILE, content, { maxChars: 600 });
    for (const chunk of chunks) {
      expect(chunk.content).toBe(lines.slice(chunk.startLine - 1, chunk.endLine).join("\n"));
    }
  });

  it("prefers to cut at blank-line boundaries", () => {
    // Two "functions" separated by a blank line, sized so the first chunk
    // would overflow partway into the second function without boundary logic.
    const fnA = ["function alpha() {", ...Array(20).fill("  doWork();"), "}"].join("\n");
    const fnB = ["function beta() {", ...Array(20).fill("  doMore();"), "}"].join("\n");
    const content = `${fnA}\n\n${fnB}`;
    const chunks = chunkFile(FILE, content, { maxChars: 300, overlapChars: 0 });
    // Some chunk should end exactly where a logical unit ends (before a blank line).
    const lines = content.split("\n");
    const boundaryEnds = chunks.filter(
      (chunk) => lines[chunk.endLine] !== undefined && lines[chunk.endLine].trim() === "",
    );
    expect(boundaryEnds.length).toBeGreaterThan(0);
  });

  it("handles a single line longer than maxChars without looping forever", () => {
    const content = "x".repeat(5000);
    const chunks = chunkFile(FILE, content, { maxChars: 1000 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].startLine).toBe(1);
    expect(chunks[0].endLine).toBe(1);
  });
});

describe("chunkFiles", () => {
  it("chunks every file and tags chunks with their file path", () => {
    const files = [
      { filePath: "a.ts", content: "const a = 1;", language: "typescript" },
      { filePath: "b.ts", content: makeLines(100), language: "typescript" },
    ];
    const chunks = chunkFiles(files, { maxChars: 500 });
    expect(chunks.some((chunk) => chunk.filePath === "a.ts")).toBe(true);
    expect(chunks.some((chunk) => chunk.filePath === "b.ts")).toBe(true);
  });
});
