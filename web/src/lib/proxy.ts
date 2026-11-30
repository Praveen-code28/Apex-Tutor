/**
 * Server-only proxy from Next.js route handlers to FastAPI.
 *
 * The browser never talks to FastAPI directly, so the session cookie stays on
 * the web origin. Request cookies, Origin (for CSRF checks) and trace headers
 * are forwarded; Set-Cookie headers from FastAPI are copied back verbatim.
 */
import { NextResponse, type NextRequest } from "next/server";

const API_INTERNAL_URL =
  process.env.API_INTERNAL_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8000";

function upstreamUnavailable(): NextResponse {
  return NextResponse.json(
    {
      detail: {
        code: "upstream_unavailable",
        message: "the identity API is not reachable",
      },
    },
    { status: 502 },
  );
}

/**
 * Headers that are copied from the browser request to FastAPI.
 *
 * ``cookie`` carries the owner session, ``origin`` satisfies the CSRF check on
 * unsafe methods, and ``traceparent`` keeps the request traceable end to end.
 */
function forwardedHeaders(request: NextRequest): Headers {
  const headers = new Headers({ accept: "application/json" });
  for (const name of ["content-type", "cookie", "origin", "traceparent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

export async function proxyJson(
  request: NextRequest,
  path: string,
): Promise<NextResponse> {
  const headers = forwardedHeaders(request);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.text() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(`${API_INTERNAL_URL}${path}`, {
      method: request.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return upstreamUnavailable();
  }

  const text = await upstream.text();
  // A 204/205/304 must not carry a body: constructing a Response with one
  // throws, which is exactly what the logout endpoint returns.
  const nullBody =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
  const response = new NextResponse(nullBody ? null : text, {
    status: upstream.status,
    headers: {
      "content-type":
        upstream.headers.get("content-type") ?? "application/json",
    },
  });

  const setCookies =
    typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : [];
  for (const cookie of setCookies) {
    response.headers.append("set-cookie", cookie);
  }

  const requestId = upstream.headers.get("x-request-id");
  if (requestId) response.headers.set("x-request-id", requestId);

  return response;
}

/**
 * Proxy a server-sent-event stream from FastAPI to the browser.
 *
 * The upstream body is handed to the response as a `ReadableStream`, so the
 * events arrive one by one instead of being buffered until the workflow
 * finishes. The cache and proxy headers are the ones the SSE contract
 * expects: no caching, no transformation and no reverse-proxy buffering.
 */
export async function proxyStream(
  request: NextRequest,
  path: string,
): Promise<Response> {
  const headers = new Headers({ accept: "text/event-stream" });
  for (const name of ["cookie", "origin", "last-event-id", "traceparent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${API_INTERNAL_URL}${path}`, {
      method: "GET",
      headers,
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return upstreamUnavailable();
  }

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") ?? "text/plain" },
    });
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      // Tell nginx (and any other buffering proxy) to pass the events through.
      "x-accel-buffering": "no",
    },
  });
}
