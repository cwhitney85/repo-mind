import { pipeline, type FeatureExtractionPipeline } from "@xenova/transformers";

import { createLogger } from "@/lib/logger";

const logger = createLogger("embeddings");

/** Output dimensionality of the all-MiniLM-L6-v2 model. */
export const EMBEDDING_DIM = 384;

const MODEL_ID = "Xenova/all-MiniLM-L6-v2";
const BATCH_SIZE = 16;

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

/** Loads the embedding model once and reuses it for the process lifetime. */
function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (extractorPromise === null) {
    logger.info(`loading embedding model ${MODEL_ID}`);
    extractorPromise = pipeline("feature-extraction", MODEL_ID);
  }
  return extractorPromise;
}

/** Embeds a single text into a normalized 384-dim vector. */
export async function embed(text: string): Promise<Float32Array> {
  const extractor = await getExtractor();
  const output = await extractor(text, { pooling: "mean", normalize: true });
  return Float32Array.from(output.data as Float32Array);
}

/**
 * Embeds many texts, processing in mini-batches to bound memory.
 * The optional onProgress callback receives the running count of embedded texts.
 */
export async function embedBatch(
  texts: string[],
  onProgress?: (embedded: number) => void,
): Promise<Float32Array[]> {
  const extractor = await getExtractor();
  const results: Float32Array[] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const output = await extractor(batch, { pooling: "mean", normalize: true });
    const data = output.data as Float32Array;
    for (let row = 0; row < batch.length; row += 1) {
      results.push(
        Float32Array.from(data.subarray(row * EMBEDDING_DIM, (row + 1) * EMBEDDING_DIM)),
      );
    }
    onProgress?.(results.length);
  }

  return results;
}
