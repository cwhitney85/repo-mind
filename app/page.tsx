"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type {
  ApiResponse,
  IngestStatus,
  RepoRecord,
} from "@/lib/types";

const RECENT_KEY = "repo-mind:recent";
const MAX_RECENT = 5;
const POLL_INTERVAL_MS = 1500;

interface IngestData {
  repoUrl: string;
  status: IngestStatus;
}

interface StatusData {
  status: IngestStatus;
  repo: RepoRecord | null;
}

/** Extracts an "owner/repo" label from a canonical GitHub URL for display. */
function repoLabel(url: string): string {
  const match = url.match(/github\.com\/([^/]+\/[^/]+)/i);
  return match ? match[1] : url;
}

/** Reads the deduplicated list of recent repo URLs from localStorage. */
function readRecents(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

/** Prepends a repo URL to the recents list, deduplicated and capped. */
function writeRecent(url: string): string[] {
  const existing = readRecents().filter((item) => item !== url);
  const next = [url, ...existing].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore write failures (e.g. storage disabled); recents are non-critical.
  }
  return next;
}

/** Human-readable label for the current ingestion phase. */
function phaseLabel(status: IngestStatus): string {
  switch (status.phase) {
    case "fetching":
      return "Fetching files…";
    case "chunking":
      return status.fileCount > 0
        ? `Chunking ${status.fileCount} files…`
        : "Chunking files…";
    case "embedding":
      return status.chunkCount > 0
        ? `Embedding ${status.embeddedCount} of ${status.chunkCount} chunks…`
        : "Embedding chunks…";
    case "storing":
      return "Storing embeddings…";
    case "done":
      return "Done";
    default:
      return "Preparing…";
  }
}

export default function Home(): React.ReactElement {
  const router = useRouter();
  const [repoUrl, setRepoUrl] = useState<string>("");
  const [ingesting, setIngesting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<IngestStatus | null>(null);
  const [recents, setRecents] = useState<string[]>([]);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setRecents(readRecents());
  }, []);

  const stopPolling = useCallback((): void => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
    };
  }, [stopPolling]);

  const goToChat = useCallback(
    (canonicalUrl: string): void => {
      setRecents(writeRecent(canonicalUrl));
      router.push(`/chat?repo=${encodeURIComponent(canonicalUrl)}`);
    },
    [router],
  );

  const pollStatus = useCallback(
    async (canonicalUrl: string): Promise<void> => {
      let payload: ApiResponse<StatusData>;
      try {
        const res = await fetch(
          `/api/status?repoUrl=${encodeURIComponent(canonicalUrl)}`,
        );
        payload = (await res.json()) as ApiResponse<StatusData>;
      } catch {
        stopPolling();
        setIngesting(false);
        setError("Network error while checking ingestion status.");
        return;
      }

      if (!payload.success || !payload.data) {
        stopPolling();
        setIngesting(false);
        setError(payload.error ?? "Failed to check ingestion status.");
        return;
      }

      const { status: current, repo } = payload.data;
      setStatus(current);

      if (current.phase === "done" || (current.phase === "idle" && repo !== null)) {
        stopPolling();
        goToChat(canonicalUrl);
        return;
      }

      if (current.phase === "error") {
        stopPolling();
        setIngesting(false);
        setError(current.error ?? "Ingestion failed.");
      }
    },
    [goToChat, stopPolling],
  );

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
      event.preventDefault();
      const trimmed = repoUrl.trim();
      if (trimmed.length === 0 || ingesting) return;

      setError(null);
      setStatus(null);
      setIngesting(true);

      let payload: ApiResponse<IngestData>;
      try {
        const res = await fetch("/api/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ repoUrl: trimmed }),
        });
        payload = (await res.json()) as ApiResponse<IngestData>;
      } catch {
        setIngesting(false);
        setError("Network error. Please check your connection and try again.");
        return;
      }

      if (!payload.success || !payload.data) {
        setIngesting(false);
        setError(payload.error ?? "Failed to start ingestion.");
        return;
      }

      const canonicalUrl = payload.data.repoUrl;
      setStatus(payload.data.status);

      stopPolling();
      pollRef.current = setInterval(() => {
        void pollStatus(canonicalUrl);
      }, POLL_INTERVAL_MS);
      void pollStatus(canonicalUrl);
    },
    [repoUrl, ingesting, pollStatus, stopPolling],
  );

  const openRecent = useCallback(
    (url: string): void => {
      router.push(`/chat?repo=${encodeURIComponent(url)}`);
    },
    [router],
  );

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-6 py-16 font-sans dark:bg-black">
      <main className="flex w-full max-w-xl flex-col items-center gap-10">
        <header className="flex flex-col items-center gap-3 text-center">
          <h1 className="bg-gradient-to-br from-indigo-500 to-fuchsia-500 bg-clip-text text-5xl font-bold tracking-tight text-transparent sm:text-6xl">
            Repo Mind
          </h1>
          <p className="text-lg text-zinc-600 dark:text-zinc-400">
            Chat with any GitHub repository
          </p>
        </header>

        <form onSubmit={handleSubmit} className="flex w-full flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              disabled={ingesting}
              placeholder="https://github.com/owner/repo"
              aria-label="GitHub repository URL"
              className="flex-1 rounded-lg border border-zinc-300 bg-white px-4 py-3 text-base text-zinc-900 shadow-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={ingesting || repoUrl.trim().length === 0}
              className="rounded-lg bg-indigo-600 px-6 py-3 text-base font-medium text-white shadow-sm transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ingesting ? "Analyzing…" : "Analyze Repo"}
            </button>
          </div>

          {error !== null && (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          )}
        </form>

        {ingesting && status !== null && (
          <div className="flex w-full items-center gap-4 rounded-lg border border-zinc-200 bg-white px-5 py-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <span
              aria-hidden
              className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent"
            />
            <div className="flex flex-1 flex-col gap-2">
              <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
                {phaseLabel(status)}
              </span>
              {status.phase === "embedding" && status.chunkCount > 0 && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (status.embeddedCount / status.chunkCount) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {recents.length > 0 && (
          <section className="flex w-full flex-col gap-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-500">
              Recent repositories
            </h2>
            <ul className="flex flex-col gap-2">
              {recents.map((url) => (
                <li key={url}>
                  <button
                    type="button"
                    onClick={() => openRecent(url)}
                    className="flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-left text-sm text-zinc-700 shadow-sm transition hover:border-indigo-400 hover:bg-indigo-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-indigo-600 dark:hover:bg-zinc-800"
                  >
                    <span className="font-mono">{repoLabel(url)}</span>
                    <span aria-hidden className="text-zinc-400">
                      &rarr;
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
