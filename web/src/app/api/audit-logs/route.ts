import type { NextRequest } from "next/server";

import { proxyJson } from "@/lib/proxy";

/** Read the append-only ledger for the caller's agents. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.search;
  const path = query ? `/api/v1/audit-logs${query}` : "/api/v1/audit-logs";
  return proxyJson(request, path);
}
