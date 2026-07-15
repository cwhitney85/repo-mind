import { NextResponse } from "next/server";
import { z } from "zod";

import { toErrorResponse } from "@/lib/api";
import { embed } from "@/lib/embeddings";
import { canonicalRepoUrl } from "@/lib/ingest";
import { chat } from "@/lib/llm";
import { createLogger } from "@/lib/logger";
import { getRepo, search } from "@/lib/vector-store";
import type { ChatStreamEvent, Citation, Message } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const logger = createLogger("api/chat");

const TOP_K = 8;

const BodySchema = z.object({
  repoUrl: z.string().min(1, "repoUrl is required"),
  question: z.string().min(1, "question is required"),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      }),
    )
    .optional(),
});

/**
 * Answers a question about an ingested repo. Streams newline-delimited JSON
 * {@link ChatStreamEvent}s: first a `sources` event with the retrieved
 * citations, then `delta` events with answer text, then `done`.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "request body must be JSON" },
      { status: 400 },
    );
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message ?? "invalid request" },
      { status: 400 },
    );
  }

  try {
    const repoUrl = canonicalRepoUrl(parsed.data.repoUrl);
    const repo = await getRepo(repoUrl);
    if (repo === null) {
      return NextResponse.json(
        { success: false, error: "repository has not been ingested yet" },
        { status: 409 },
      );
    }

    const queryEmbedding = await embed(parsed.data.question);
    const results = await search(queryEmbedding, repoUrl, TOP_K);

    const citations: Citation[] = results.map((result) => ({
      filePath: result.filePath,
      startLine: result.startLine,
      endLine: result.endLine,
      content: result.content,
      score: result.score,
    }));
    const context = results.map(
      (result) => `[${result.filePath}:${result.startLine}-${result.endLine}]\n${result.content}`,
    );

    const messages: Message[] = [
      ...(parsed.data.history ?? []),
      { role: "user", content: parsed.data.question },
    ];
    const llmStream = await chat(messages, context);

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: ChatStreamEvent): void => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };
        send({ type: "sources", sources: citations });
        const reader = llmStream.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const text = decoder.decode(value, { stream: true });
            if (text) send({ type: "delta", text });
          }
          send({ type: "done" });
        } catch (error) {
          logger.error("chat stream failed", error);
          send({
            type: "error",
            error: error instanceof Error ? error.message : "stream failed",
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
