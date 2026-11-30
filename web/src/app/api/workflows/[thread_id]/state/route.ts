import type { NextRequest } from "next/server";

import { proxyJson } from "@/lib/proxy";

type Context = { params: Promise<{ thread_id: string }> };

/** Read the current state of one workflow thread. */
export async function GET(request: NextRequest, context: Context) {
  const { thread_id } = await context.params;
  return proxyJson(
    request,
    `/api/v1/workflows/${encodeURIComponent(thread_id)}/state`,
  );
}
