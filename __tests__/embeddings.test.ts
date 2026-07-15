import { describe, expect, it } from "vitest";

import { EMBEDDING_DIM, embed, embedBatch } from "@/lib/embeddings";

// The first call downloads the model (~25 MB) into the local cache, so these
// tests get a generous timeout. Subsequent runs are fast.
const MODEL_TIMEOUT = 300_000;

function cosine(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

describe("embeddings", () => {
  it(
    "embeds a string into a normalized 384-dim Float32Array",
    async () => {
      const vector = await embed("function add(a, b) { return a + b; }");
      expect(vector).toBeInstanceOf(Float32Array);
      expect(vector).toHaveLength(EMBEDDING_DIM);
      expect(cosine(vector, vector)).toBeCloseTo(1, 3);
    },
    MODEL_TIMEOUT,
  );

  it(
    "embeds batches with per-text vectors and reports progress",
    async () => {
      const texts = ["alpha", "beta", "gamma"];
      const progress: number[] = [];
      const vectors = await embedBatch(texts, (count) => progress.push(count));
      expect(vectors).toHaveLength(3);
      for (const vector of vectors) {
        expect(vector).toHaveLength(EMBEDDING_DIM);
      }
      expect(progress.at(-1)).toBe(3);
      // Batch output must match single-text output for the same input.
      const single = await embed("beta");
      expect(cosine(vectors[1], single)).toBeGreaterThan(0.99);
    },
    MODEL_TIMEOUT,
  );

  it(
    "ranks semantically similar texts higher",
    async () => {
      const [query, related, unrelated] = await embedBatch([
        "read a file from disk",
        "load the contents of a file from the filesystem",
        "bake a chocolate cake",
      ]);
      expect(cosine(query, related)).toBeGreaterThan(cosine(query, unrelated));
    },
    MODEL_TIMEOUT,
  );
});
