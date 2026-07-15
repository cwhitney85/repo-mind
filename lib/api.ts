import { GithubError } from "@/lib/github";
import { LlmError } from "@/lib/llm";

const GITHUB_ERROR_STATUS: Record<GithubError["code"], number> = {
  INVALID_URL: 400,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  TOO_LARGE: 413,
  FETCH_FAILED: 502,
};

/** Maps a thrown error to a user-facing message and HTTP status code. */
export function toErrorResponse(error: unknown): { message: string; status: number } {
  if (error instanceof GithubError) {
    return { message: error.message, status: GITHUB_ERROR_STATUS[error.code] };
  }
  if (error instanceof LlmError) {
    return { message: error.message, status: 502 };
  }
  return {
    message: error instanceof Error ? error.message : "unexpected error",
    status: 500,
  };
}
