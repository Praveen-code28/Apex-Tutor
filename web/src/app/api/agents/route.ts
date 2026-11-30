import type { NextRequest } from "next/server";

import { proxyJson } from "@/lib/proxy";

export async function GET(request: NextRequest) {
  return proxyJson(request, "/api/v1/agents");
}

export async function POST(request: NextRequest) {
  return proxyJson(request, "/api/v1/agents");
}
