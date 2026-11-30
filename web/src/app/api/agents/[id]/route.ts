import type { NextRequest } from "next/server";

import { proxyJson } from "@/lib/proxy";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return proxyJson(request, `/api/v1/agents/${encodeURIComponent(id)}`);
}
