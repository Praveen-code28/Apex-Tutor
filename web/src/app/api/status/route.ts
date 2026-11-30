import { NextResponse } from "next/server";

/**
 * Read-only readiness probe for the global status strip.
 *
 * The browser cannot reach FastAPI directly (different origin), so this route
 * asks the API's `/readyz` endpoint server-side and reduces the answer to the
 * three facts the shell needs. It never touches the session or the treasury.
 */

const API_INTERNAL_URL =
  process.env.API_INTERNAL_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8000";

type ReadyBody = {
  status?: string;
  environment?: string;
  database?: string;
  redis?: string;
};

export const dynamic = "force-dynamic";

export async function GET() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    const upstream = await fetch(`${API_INTERNAL_URL}/readyz`, {
      cache: "no-store",
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    const body = (await upstream.json().catch(() => ({}))) as ReadyBody;

    return NextResponse.json({
      api: upstream.ok && body.status === "ok",
      database: body.database === "up",
      redis: body.redis === "up",
      environment: body.environment ?? null,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({
      api: false,
      database: false,
      redis: false,
      environment: null,
      checkedAt: new Date().toISOString(),
    });
  } finally {
    clearTimeout(timer);
  }
}
