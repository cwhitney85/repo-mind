import { NextResponse } from "next/server";
import { z } from "zod";

import { toErrorResponse } from "@/lib/api";
import { canonicalRepoUrl, startIngest } from "@/lib/ingest";
import type { ApiResponse, IngestStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  repoUrl: z.string().min(1, "repoUrl is required"),
});

interface IngestData {
  repoUrl: string;
  status: IngestStatus;
}

type IngestResponse = NextResponse<ApiResponse<IngestData>>;

/** Kicks off (or reports on) ingestion of a GitHub repository. */
export async function POST(request: Request): Promise<IngestResponse> {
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
    const status = startIngest(repoUrl);
    return NextResponse.json({ success: true, data: { repoUrl, status } });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
