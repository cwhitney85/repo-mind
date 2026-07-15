import fs from "node:fs";

import { expect, test } from "@playwright/test";

// Small public repo: a handful of JS/TS/MD files, fast to ingest on CPU.
const REPO_URL = "https://github.com/sindresorhus/slugify";
const REPO_LABEL = "sindresorhus/slugify";

/** The chat leg needs a real OpenRouter key (in the env or the .env file). */
function hasOpenRouterKey(): boolean {
  if (process.env.OPENROUTER_API_KEY) return true;
  try {
    return /^OPENROUTER_API_KEY=.+/m.test(fs.readFileSync(".env", "utf-8"));
  } catch {
    return false;
  }
}

// The chat test relies on the repo ingested by the first test.
test.describe.configure({ mode: "serial" });

test("ingests a public repo from the landing page", async ({ page }) => {
  // Ingestion downloads the repo and embeds every chunk locally — give it room.
  test.setTimeout(600_000);

  await page.goto("/");
  await page.getByLabel("GitHub repository URL").fill(REPO_URL);
  await page.getByRole("button", { name: "Analyze Repo" }).click();

  // Ingestion runs, then the app redirects to the chat page for this repo.
  await page.waitForURL(/\/chat\?repo=/, { timeout: 480_000 });
  await expect(page.getByText(REPO_LABEL).first()).toBeVisible();
});

test("answers a question with file citations", async ({ page }) => {
  test.skip(!hasOpenRouterKey(), "OPENROUTER_API_KEY not set — skipping chat leg");
  test.setTimeout(300_000);

  await page.goto(`/chat?repo=${encodeURIComponent(REPO_URL)}`);
  await page.getByPlaceholder("Ask about this codebase…").fill("What does this project do?");
  await page.getByRole("button", { name: "Send" }).click();

  // The answer must arrive with at least one clickable file citation chip
  // (rendered as "<path>:<line>"), proving retrieval grounded the response.
  const citation = page.getByRole("button", { name: /\.(ts|js|md|json|yml|yaml):\d+/ });
  await expect(citation.first()).toBeVisible({ timeout: 180_000 });

  // And the assistant bubble should contain non-empty text.
  const answer = page.locator("main .justify-start").last();
  await expect(answer).not.toHaveText(/^\s*$/);
});
