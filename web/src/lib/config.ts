/**
 * Public runtime configuration.
 *
 * NEXT_PUBLIC_* values are inlined at build time, so this file must stay free of
 * server-only imports.
 */
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export const API_DOCS_URL = `${API_BASE_URL}/docs`;
export const API_READY_URL = `${API_BASE_URL}/readyz`;
