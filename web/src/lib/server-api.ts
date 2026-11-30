/**
 * Server-component fetch helper. Reads the HttpOnly cookie through Next's
 * server context and never exposes it to client JavaScript.
 */
import { cookies } from "next/headers";

const API_INTERNAL_URL =
  process.env.API_INTERNAL_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8000";

export async function serverApi<T>(path: string): Promise<T | null> {
  const cookieStore = await cookies();
  try {
    const response = await fetch(`${API_INTERNAL_URL}${path}`, {
      headers: {
        accept: "application/json",
        cookie: cookieStore.toString(),
      },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}
