import { NextResponse } from "next/server";

import { toErrorResponse } from "@/lib/api";
import { canonicalRepoUrl, getIngestStatus } from "@/lib/ingest";
import { getRepo } from "@/lib/vector-store";
import type { ApiResponse, IngestStatus, RepoRecord } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface StatusData {
  repoUrl: string;
  status: IngestStatus;
  repo: RepoRecord | null;
}

type StatusResponse = NextResponse<ApiResponse<StatusData>>;

/**
 * Reports ingestion progress for a repo. `status` reflects the in-flight job
 * in this server process; `repo` is non-null once an ingestion has completed
 * (possibly in an earlier run) and the repo is queryable.
 */
export async function GET(request: Request): Promise<StatusResponse> {
  const rawUrl = new URL(request.url).searchParams.get("repoUrl");
  if (!rawUrl) {
    return NextResponse.json(
      { success: false, error: "repoUrl query parameter is required" },
      { status: 400 },
    );
  }

  try {
    const repoUrl = canonicalRepoUrl(rawUrl);
    const status = getIngestStatus(repoUrl);
    const repo = await getRepo(repoUrl);
    return NextResponse.json({ success: true, data: { repoUrl, status, repo } });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
