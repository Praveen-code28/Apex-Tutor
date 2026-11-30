import type { NextRequest } from "next/server";

import { proxyStream } from "@/lib/proxy";

type Context = { params: Promise<{ thread_id: string }> };

// The stream must never be cached or statically optimised.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Stream the workflow state transitions as server-sent events. */
export async function GET(request: NextRequest, context: Context) {
  const { thread_id } = await context.params;
  return proxyStream(
    request,
    `/api/v1/workflows/${encodeURIComponent(thread_id)}/stream`,
  );
}
