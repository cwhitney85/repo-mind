"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter";
import go from "react-syntax-highlighter/dist/esm/languages/prism/go";
import java from "react-syntax-highlighter/dist/esm/languages/prism/java";
import javascript from "react-syntax-highlighter/dist/esm/languages/prism/javascript";
import json from "react-syntax-highlighter/dist/esm/languages/prism/json";
import jsx from "react-syntax-highlighter/dist/esm/languages/prism/jsx";
import markdown from "react-syntax-highlighter/dist/esm/languages/prism/markdown";
import python from "react-syntax-highlighter/dist/esm/languages/prism/python";
import ruby from "react-syntax-highlighter/dist/esm/languages/prism/ruby";
import rust from "react-syntax-highlighter/dist/esm/languages/prism/rust";
import tsx from "react-syntax-highlighter/dist/esm/languages/prism/tsx";
import typescript from "react-syntax-highlighter/dist/esm/languages/prism/typescript";
import yaml from "react-syntax-highlighter/dist/esm/languages/prism/yaml";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";

import type { ChatStreamEvent, Citation, Message } from "@/lib/types";

SyntaxHighlighter.registerLanguage("typescript", typescript);
SyntaxHighlighter.registerLanguage("tsx", tsx);
SyntaxHighlighter.registerLanguage("javascript", javascript);
SyntaxHighlighter.registerLanguage("jsx", jsx);
SyntaxHighlighter.registerLanguage("python", python);
SyntaxHighlighter.registerLanguage("go", go);
SyntaxHighlighter.registerLanguage("rust", rust);
SyntaxHighlighter.registerLanguage("java", java);
SyntaxHighlighter.registerLanguage("ruby", ruby);
SyntaxHighlighter.registerLanguage("markdown", markdown);
SyntaxHighlighter.registerLanguage("json", json);
SyntaxHighlighter.registerLanguage("yaml", yaml);

interface ChatMessage extends Message {
  sources?: Citation[];
  failed?: boolean;
}

const HIGHLIGHT_LANGUAGES: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  py: "python",
  go: "go",
  rs: "rust",
  java: "java",
  rb: "ruby",
  md: "markdown",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
};

function languageFor(filePath: string): string {
  const ext = filePath.slice(filePath.lastIndexOf(".") + 1).toLowerCase();
  return HIGHLIGHT_LANGUAGES[ext] ?? "text";
}

function repoLabel(repoUrl: string): string {
  return repoUrl.replace(/^https:\/\/github\.com\//, "");
}

function parseStreamLine(line: string): ChatStreamEvent | null {
  try {
    return JSON.parse(line) as ChatStreamEvent;
  } catch {
    return null;
  }
}

/** Split chat layout: message thread (left) and cited source files (right). */
export function ChatView(): React.ReactElement {
  const searchParams = useSearchParams();
  const repoUrl = searchParams.get("repo") ?? "";

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState<string>("");
  const [streaming, setStreaming] = useState<boolean>(false);
  const [expandedSource, setExpandedSource] = useState<number | null>(0);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const lastSources: Citation[] =
    [...messages].reverse().find((message) => message.sources?.length)?.sources ?? [];

  async function sendQuestion(): Promise<void> {
    const question = input.trim();
    if (question.length === 0 || streaming || repoUrl.length === 0) return;

    const history: Message[] = messages
      .filter((message) => !message.failed)
      .slice(-12)
      .map((message) => ({ role: message.role, content: message.content }));

    setInput("");
    setStreaming(true);
    setExpandedSource(0);
    setMessages((previous) => [
      ...previous,
      { role: "user", content: question },
      { role: "assistant", content: "" },
    ]);

    const updateAssistant = (update: (message: ChatMessage) => ChatMessage): void => {
      setMessages((previous) => {
        const next = [...previous];
        next[next.length - 1] = update(next[next.length - 1]);
        return next;
      });
    };

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl, question, history }),
      });

      if (!response.ok || response.body === null) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        updateAssistant((message) => ({
          ...message,
          failed: true,
          content: payload?.error ?? `request failed (${response.status})`,
        }));
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim().length === 0) continue;
          const event = parseStreamLine(line);
          if (event === null) continue;
          if (event.type === "sources") {
            updateAssistant((message) => ({ ...message, sources: event.sources }));
          } else if (event.type === "delta") {
            updateAssistant((message) => ({
              ...message,
              content: message.content + event.text,
            }));
          } else if (event.type === "error") {
            updateAssistant((message) => ({
              ...message,
              failed: true,
              content: message.content || event.error,
            }));
          }
        }
      }
    } catch (error) {
      updateAssistant((message) => ({
        ...message,
        failed: true,
        content: error instanceof Error ? error.message : "network error",
      }));
    } finally {
      setStreaming(false);
    }
  }

  if (repoUrl.length === 0) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-zinc-950 text-zinc-300">
        <p>No repository selected.</p>
        <Link href="/" className="text-indigo-400 underline hover:text-indigo-300">
          Choose a repository
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-zinc-950 text-zinc-100">
      <header className="flex items-center justify-between border-b border-zinc-800 px-6 py-3">
        <Link href="/" className="font-semibold tracking-tight text-indigo-400">
          Repo Mind
        </Link>
        <div className="flex items-center gap-3 text-sm text-zinc-400">
          <span className="rounded-full border border-zinc-700 px-3 py-1 font-mono">
            {repoLabel(repoUrl)}
          </span>
          <Link href="/" className="text-zinc-500 hover:text-zinc-300">
            switch repo
          </Link>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="flex min-h-0 w-2/3 flex-col border-r border-zinc-800">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
            {messages.length === 0 && (
              <p className="pt-16 text-center text-sm text-zinc-500">
                Ask anything about{" "}
                <span className="font-mono text-zinc-400">{repoLabel(repoUrl)}</span> — e.g.
                “What does this project do?”
              </p>
            )}
            {messages.map((message, index) => (
              <div
                key={index}
                className={message.role === "user" ? "flex justify-end" : "flex justify-start"}
              >
                <div
                  className={
                    message.role === "user"
                      ? "max-w-[80%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2 text-sm whitespace-pre-wrap"
                      : message.failed
                        ? "max-w-[85%] rounded-2xl rounded-bl-sm border border-red-800 bg-red-950/40 px-4 py-2 text-sm whitespace-pre-wrap text-red-300"
                        : "max-w-[85%] rounded-2xl rounded-bl-sm bg-zinc-800 px-4 py-2 text-sm whitespace-pre-wrap"
                  }
                >
                  {message.content ||
                    (message.role === "assistant" && streaming && index === messages.length - 1 ? (
                      <span className="animate-pulse text-zinc-400">thinking…</span>
                    ) : (
                      message.content
                    ))}
                  {message.sources && message.sources.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1 border-t border-zinc-700 pt-2">
                      {message.sources.map((source, sourceIndex) => (
                        <button
                          key={sourceIndex}
                          type="button"
                          onClick={() => setExpandedSource(sourceIndex)}
                          className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-xs text-indigo-400 hover:bg-zinc-700"
                        >
                          {source.filePath}:{source.startLine}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={threadEndRef} />
          </div>

          <form
            className="flex gap-2 border-t border-zinc-800 px-6 py-4"
            onSubmit={(event) => {
              event.preventDefault();
              void sendQuestion();
            }}
          >
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask about this codebase…"
              disabled={streaming}
              className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm outline-none placeholder:text-zinc-600 focus:border-indigo-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={streaming || input.trim().length === 0}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-medium hover:bg-indigo-500 disabled:opacity-40"
            >
              {streaming ? "Streaming…" : "Send"}
            </button>
          </form>
        </main>

        <aside className="flex min-h-0 w-1/3 flex-col">
          <h2 className="border-b border-zinc-800 px-4 py-3 text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Sources
          </h2>
          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {lastSources.length === 0 && (
              <p className="pt-8 text-center text-xs text-zinc-600">
                Cited file snippets will appear here.
              </p>
            )}
            {lastSources.map((source, index) => (
              <div key={index} className="overflow-hidden rounded-lg border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setExpandedSource(expandedSource === index ? null : index)}
                  className="flex w-full items-center justify-between gap-2 bg-zinc-900 px-3 py-2 text-left hover:bg-zinc-800"
                >
                  <span className="truncate font-mono text-xs text-indigo-400">
                    {source.filePath}:{source.startLine}-{source.endLine}
                  </span>
                  <span className="shrink-0 text-[10px] text-zinc-500">
                    {(source.score * 100).toFixed(0)}%
                  </span>
                </button>
                {expandedSource === index && (
                  <SyntaxHighlighter
                    language={languageFor(source.filePath)}
                    style={oneDark}
                    startingLineNumber={source.startLine}
                    showLineNumbers
                    customStyle={{ margin: 0, fontSize: "11px", background: "#18181b" }}
                  >
                    {source.content}
                  </SyntaxHighlighter>
                )}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
