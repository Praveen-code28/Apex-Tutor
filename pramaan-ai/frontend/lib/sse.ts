import { ApiError, streamMessage, type MessageInput } from "./api";
import type { StreamEvent } from "./types";

/**
 * Read a text/event-stream response body incrementally. Handles CRLF, multi
 * line `data:` frames, comments, and the final frame when the stream closes.
 */
export async function* parseSSE(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<{ event: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const parsed = parseFrame(frame);
        if (parsed) yield parsed;
        boundary = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode();
    const parsed = parseFrame(buffer);
    if (parsed) yield parsed;
  } finally {
    reader.releaseLock();
  }
}

function parseFrame(frame: string): { event: string; data: string } | null {
  let event = "message";
  const data: string[] = [];
  for (const line of frame.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      data.push(line.slice(5).replace(/^ /, ""));
    }
  }
  if (!data.length) return null;
  return { event, data: data.join("\n") };
}

export interface StreamHandlers {
  onEvent: (event: StreamEvent) => void;
  onNetworkError?: (error: Error) => void;
}

/**
 * POST a learner message and consume the SSE tutor stream. The backend only
 * emits tokens after the adversarial critic has cleared the draft.
 */
export async function readTutorStream(
  sessionId: string,
  input: MessageInput,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await streamMessage(sessionId, input, signal);
  } catch (error) {
    if ((error as Error).name === "AbortError") return;
    handlers.onNetworkError?.(error as Error);
    return;
  }

  if (!response.ok || !response.body) {
    let message = `Tutor stream failed (${response.status}).`;
    try {
      const payload = (await response.json()) as { detail?: unknown };
      if (typeof payload.detail === "string") message = payload.detail;
    } catch {
      // keep the status message
    }
    handlers.onEvent({ type: "error", message });
    throw new ApiError(message, response.status);
  }

  for await (const frame of parseSSE(response.body)) {
    let payload: unknown;
    try {
      payload = JSON.parse(frame.data);
    } catch {
      continue;
    }
    if (!payload || typeof payload !== "object") continue;
    const event = { ...(payload as Record<string, unknown>), type: frame.event };
    handlers.onEvent(event as unknown as StreamEvent);
  }
}
