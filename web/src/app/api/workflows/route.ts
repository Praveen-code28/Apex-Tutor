import type { NextRequest } from "next/server";

import { proxyJson } from "@/lib/proxy";

/** List the caller's workflow threads. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.search;
  const path = query ? `/api/v1/workflows${query}` : "/api/v1/workflows";
  return proxyJson(request, path);
}

/** Start a new workflow execution. */
export async function POST(request: NextRequest) {
  return proxyJson(request, "/api/v1/workflows/start");
}
