import type { NextRequest } from "next/server";

import { proxyJson } from "@/lib/proxy";

type Context = { params: Promise<{ thread_id: string }> };

/** Resume a paused workflow after the human decision. */
export async function POST(request: NextRequest, context: Context) {
  const { thread_id } = await context.params;
  return proxyJson(
    request,
    `/api/v1/workflows/${encodeURIComponent(thread_id)}/resume`,
  );
}
