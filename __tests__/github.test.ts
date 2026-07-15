import { describe, expect, it, vi, beforeEach } from "vitest";

import { GithubError, fetchRepoFiles, parseRepoUrl } from "@/lib/github";

const mocks = vi.hoisted(() => ({
  reposGet: vi.fn(),
  getTree: vi.fn(),
  getBlob: vi.fn(),
}));

vi.mock("octokit", () => ({
  Octokit: class {
    rest = {
      repos: { get: mocks.reposGet },
      git: { getTree: mocks.getTree, getBlob: mocks.getBlob },
    };
  },
}));

function base64(text: string): string {
  return Buffer.from(text, "utf-8").toString("base64");
}

describe("parseRepoUrl", () => {
  it("parses a plain HTTPS URL", () => {
    expect(parseRepoUrl("https://github.com/octocat/hello-world")).toEqual({
      owner: "octocat",
      repo: "hello-world",
    });
  });

  it("parses URLs with .git suffix, trailing slash, and extra path segments", () => {
    expect(parseRepoUrl("https://github.com/octocat/hello.git")).toEqual({
      owner: "octocat",
      repo: "hello",
    });
    expect(parseRepoUrl("https://github.com/octocat/hello/")).toEqual({
      owner: "octocat",
      repo: "hello",
    });
    expect(parseRepoUrl("https://github.com/octocat/hello/tree/main/src")).toEqual({
      owner: "octocat",
      repo: "hello",
    });
    expect(parseRepoUrl("github.com/octocat/hello")).toEqual({
      owner: "octocat",
      repo: "hello",
    });
  });

  it("parses owner/repo shorthand", () => {
    expect(parseRepoUrl("octocat/hello-world")).toEqual({
      owner: "octocat",
      repo: "hello-world",
    });
  });

  it("throws INVALID_URL for non-GitHub input", () => {
    for (const bad of ["", "not a url", "https://gitlab.com/a/b", "just-one-word"]) {
      try {
        parseRepoUrl(bad);
        expect.unreachable(`expected ${bad} to throw`);
      } catch (error) {
        expect(error).toBeInstanceOf(GithubError);
        expect((error as GithubError).code).toBe("INVALID_URL");
      }
    }
  });
});

describe("fetchRepoFiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.reposGet.mockResolvedValue({ data: { default_branch: "main" } });
  });

  it("fetches, filters, and decodes repo files", async () => {
    mocks.getTree.mockResolvedValue({
      data: {
        tree: [
          { type: "blob", path: "src/index.ts", sha: "sha1", size: 100 },
          { type: "blob", path: "README.md", sha: "sha2", size: 100 },
          // Should all be filtered out:
          { type: "blob", path: "node_modules/dep/index.js", sha: "sha3", size: 100 },
          { type: "blob", path: "logo.png", sha: "sha4", size: 100 },
          { type: "blob", path: "big.ts", sha: "sha5", size: 200 * 1024 },
          { type: "tree", path: "src", sha: "sha6" },
        ],
      },
    });
    mocks.getBlob.mockImplementation(({ file_sha }: { file_sha: string }) => {
      const contents: Record<string, string> = {
        sha1: "export const x = 1;",
        sha2: "# Hello",
      };
      return Promise.resolve({ data: { content: base64(contents[file_sha]) } });
    });

    const files = await fetchRepoFiles("https://github.com/octocat/hello");
    expect(files).toHaveLength(2);
    expect(files).toContainEqual({
      filePath: "src/index.ts",
      content: "export const x = 1;",
      language: "typescript",
    });
    expect(files).toContainEqual({
      filePath: "README.md",
      content: "# Hello",
      language: "markdown",
    });
  });

  it("maps 404 errors to NOT_FOUND", async () => {
    mocks.reposGet.mockRejectedValue(Object.assign(new Error("Not Found"), { status: 404 }));
    await expect(fetchRepoFiles("octocat/missing")).rejects.toMatchObject({
      name: "GithubError",
      code: "NOT_FOUND",
    });
  });

  it("maps 403 errors to RATE_LIMITED", async () => {
    mocks.reposGet.mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));
    await expect(fetchRepoFiles("octocat/hello")).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
  });

  it("rejects repos with too many matching files", async () => {
    mocks.getTree.mockResolvedValue({
      data: {
        tree: Array.from({ length: 1001 }, (_, i) => ({
          type: "blob",
          path: `file${i}.ts`,
          sha: `sha${i}`,
          size: 10,
        })),
      },
    });
    await expect(fetchRepoFiles("octocat/huge")).rejects.toMatchObject({
      code: "TOO_LARGE",
    });
  });
});
