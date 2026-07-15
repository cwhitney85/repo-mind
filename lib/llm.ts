import OpenAI from "openai";

import { createLogger } from "@/lib/logger";
import type { Message } from "@/lib/types";

const logger = createLogger("llm");

const SYSTEM_PROMPT =
  "You are a code assistant. Answer questions about the repository using the " +
  "provided context. Always cite file paths and line numbers. If the context " +
  "doesn't contain the answer, say so.";

const DEFAULT_MODEL = "anthropic/claude-sonnet-4";

/** Typed error for LLM failures. */
export class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmError";
  }
}

/** Optional overrides, mainly for tests. */
export interface ChatOptions {
  client?: OpenAI;
  model?: string;
}

let defaultClient: OpenAI | null = null;

function getClient(): OpenAI {
  if (defaultClient === null) {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      throw new LlmError("OPENROUTER_API_KEY is not set");
    }
    defaultClient = new OpenAI({
      apiKey,
      baseURL: "https://openrouter.ai/api/v1",
    });
  }
  return defaultClient;
}

/** Formats retrieved chunks into the context block the model sees. */
export function formatContext(context: string[]): string {
  if (context.length === 0) return "(no relevant context found)";
  return context.join("\n\n---\n\n");
}

/**
 * Streams a chat completion grounded in the retrieved context.
 * Returns a byte stream of the assistant's answer text.
 */
export async function chat(
  messages: Message[],
  context: string[],
  options?: ChatOptions,
): Promise<ReadableStream<Uint8Array>> {
  const client = options?.client ?? getClient();
  const model = options?.model ?? process.env.OPENROUTER_MODEL ?? DEFAULT_MODEL;

  try {
    const stream = await client.chat.completions.create({
      model,
      stream: true,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "system",
          content: `Repository context:\n\n${formatContext(context)}`,
        },
        ...messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      ],
    });

    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const part of stream) {
            const delta = part.choices[0]?.delta?.content;
            if (delta) {
              controller.enqueue(encoder.encode(delta));
            }
          }
          controller.close();
        } catch (error) {
          logger.error("stream failed mid-response", error);
          controller.error(
            new LlmError(error instanceof Error ? error.message : String(error)),
          );
        }
      },
    });
  } catch (error) {
    if (error instanceof LlmError) throw error;
    throw new LlmError(error instanceof Error ? error.message : String(error));
  }
}
