"use client";

/** Tiny JSON fetch wrapper with structured FastAPI errors. */

import type { ApiErrorBody } from "./types";

export class ClientApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "ClientApiError";
    this.code = code;
    this.status = status;
  }
}

function describeError(body: ApiErrorBody, status: number): ClientApiError {
  const detail = body.detail;

  if (Array.isArray(detail)) {
    const first = detail[0];
    const message =
      first && typeof first === "object" && typeof first.msg === "string"
        ? first.msg
        : "the request was rejected";
    return new ClientApiError(message, "validation_error", status);
  }

  if (detail && typeof detail === "object") {
    return new ClientApiError(
      detail.message ?? "request failed",
      detail.code ?? "request_failed",
      status,
    );
  }

  if (typeof detail === "string") {
    return new ClientApiError(detail, "request_failed", status);
  }

  return new ClientApiError("request failed", "request_failed", status);
}

export async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as T & ApiErrorBody;
  if (!response.ok) {
    throw describeError(body, response.status);
  }
  return body;
}
