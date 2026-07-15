# Repo Mind

Chat with any GitHub repository. Paste a repo URL, Repo Mind pulls the codebase, chunks and
embeds it locally, and answers your questions grounded in the actual source — with file and
line citations (RAG).

## How it works

1. **Ingest** — the repo's default branch is fetched via the GitHub API, code files are split
   into ~500-token overlapping chunks, and each chunk is embedded **locally** with
   Transformers.js (`all-MiniLM-L6-v2`, no API key needed). Embeddings live in SQLite.
2. **Ask** — your question is embedded, the top-K most similar chunks are retrieved by cosine
   similarity, and an LLM (via OpenRouter) streams an answer grounded in those chunks.
3. **Verify** — every answer links the exact file snippets it was based on.

## Requirements

- Node.js 20.19+ (tested on 24) and pnpm 11 (pinned via `packageManager`; run `corepack enable` if needed)
- An [OpenRouter](https://openrouter.ai/) API key for chat

## Setup

```sh
pnpm install
cp .env.example .env   # then fill in OPENROUTER_API_KEY
pnpm dev               # http://localhost:3000
```

### Environment variables

| Variable             | Required | Purpose                                              |
| -------------------- | -------- | ---------------------------------------------------- |
| `OPENROUTER_API_KEY` | yes      | LLM chat completions                                 |
| `GITHUB_TOKEN`       | no       | Raises GitHub rate limit from 60 to 5000 req/hr      |
| `OPENROUTER_MODEL`   | no       | Defaults to `anthropic/claude-sonnet-4`              |
| `DATABASE_PATH`      | no       | Defaults to `./data/repo-mind.db`                    |

## Testing

```sh
pnpm test        # Vitest unit tests (chunker, vector store, github, llm, embeddings)
pnpm test:e2e    # Playwright: ingests a real repo end-to-end in a browser
pnpm build       # production build (zero TypeScript errors expected)
pnpm lint        # ESLint
```

Notes:
- First `pnpm test:e2e` run needs `npx playwright install chromium`.
- The E2E chat test is skipped automatically when `OPENROUTER_API_KEY` isn't set; the
  ingestion flow is always exercised. Without `GITHUB_TOKEN`, repeated E2E runs can hit
  GitHub's 60 req/hr unauthenticated rate limit.
- The first embedding call downloads the model (~25 MB) into a local cache.

## Architecture

```
app/
  page.tsx              # Landing: repo URL input, ingestion progress, recent repos
  chat/                 # Chat UI: streaming answers + cited source snippets
  api/
    ingest/route.ts     # POST { repoUrl } — fetch, chunk, embed, store
    status/route.ts     # GET ?repoUrl= — ingestion progress polling
    chat/route.ts       # POST { repoUrl, question, history? } — streams ndjson events
lib/
  github.ts             # Octokit fetching (tree walk, filters, typed errors)
  chunker.ts            # Boundary-aware line chunking with overlap
  embeddings.ts         # Transformers.js MiniLM embeddings (local, cached model)
  vector-store.ts       # SQLite storage + cosine similarity search
  llm.ts                # OpenRouter streaming chat client
  ingest.ts             # Ingestion job orchestration + progress registry
```

Chat responses stream as newline-delimited JSON events: `sources` (citations) → `delta`*
(answer text) → `done`.

## Constraints worth knowing

- Cosine search happens in TypeScript over all of a repo's chunks — fine at demo scale
  (capped at 1000 files/repo), not a vector DB replacement.
- Ingestion progress is tracked in server memory, so it assumes a single long-lived server
  process (`next dev`, `next start`) — not a serverless deployment.
