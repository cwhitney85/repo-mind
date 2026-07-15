import type OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";

import { LlmError, chat, formatContext } from "@/lib/llm";
import type { Message } from "@/lib/types";

interface CapturedRequest {
  model: string;
  stream: boolean;
  messages: Array<{ role: string; content: string }>;
}

/** Builds a fake OpenAI client whose stream yields the given text pieces. */
function fakeClient(pieces: string[], captured: CapturedRequest[]): OpenAI {
  const client = {
    chat: {
      completions: {
        create: vi.fn((request: CapturedRequest) => {
          captured.push(request);
          return Promise.resolve({
            async *[Symbol.asyncIterator]() {
              for (const piece of pieces) {
                yield { choices: [{ delta: { content: piece } }] };
              }
            },
          });
        }),
      },
    },
  };
  return client as unknown as OpenAI;
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  return text;
}

const QUESTION: Message[] = [{ role: "user", content: "What does this repo do?" }];

describe("formatContext", () => {
  it("joins chunks with separators", () => {
    expect(formatContext(["a", "b"])).toBe("a\n\n---\n\nb");
  });

  it("falls back to a placeholder when empty", () => {
    expect(formatContext([])).toContain("no relevant context");
  });
});

describe("chat", () => {
  it("streams the completion text back as bytes", async () => {
    const captured: CapturedRequest[] = [];
    const client = fakeClient(["Hello", " ", "world"], captured);
    const stream = await chat(QUESTION, ["[a.ts:1-5]\ncode"], { client, model: "test/model" });
    expect(await readAll(stream)).toBe("Hello world");
  });

  it("sends the system prompt, context, and conversation to the model", async () => {
    const captured: CapturedRequest[] = [];
    const client = fakeClient(["ok"], captured);
    const history: Message[] = [
      { role: "user", content: "first question" },
      { role: "assistant", content: "first answer" },
      { role: "user", content: "second question" },
    ];
    await chat(history, ["[lib/a.ts:1-10]\nconst a = 1;"], { client, model: "test/model" });

    expect(captured).toHaveLength(1);
    const { model, stream, messages } = captured[0];
    expect(model).toBe("test/model");
    expect(stream).toBe(true);
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("cite file paths");
    expect(messages[1].role).toBe("system");
    expect(messages[1].content).toContain("[lib/a.ts:1-10]");
    expect(messages.slice(2)).toEqual(history);
  });

  it("wraps client failures in LlmError", async () => {
    const client = {
      chat: {
        completions: {
          create: vi.fn(() => Promise.reject(new Error("boom"))),
        },
      },
    } as unknown as OpenAI;
    await expect(chat(QUESTION, [], { client, model: "test/model" })).rejects.toBeInstanceOf(
      LlmError,
    );
  });
});
