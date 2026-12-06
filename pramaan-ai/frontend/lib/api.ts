import type {
  Assessment,
  AssessmentKind,
  Concept,
  CurriculumGraph,
  Grading,
  Intent,
  Receipt,
  ReceiptVerify,
  SessionDetail,
} from "./types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ??
  "http://127.0.0.1:8000/api/v1";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function detailMessage(payload: unknown): string {
  if (typeof payload === "string") return payload;
  if (payload && typeof payload === "object") {
    const detail = (payload as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          if (item && typeof item === "object" && "msg" in item) {
            return String((item as { msg: unknown }).msg);
          }
          return String(item);
        })
        .join("; ");
    }
  }
  return "The request failed.";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = await response.text();
    }
    throw new ApiError(detailMessage(payload), response.status);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function listConcepts(): Promise<Concept[]> {
  return request<Concept[]>("/concepts");
}

export function createSession(input: {
  concept_slug: string;
  learner_name: string;
  mode?: "guided" | "diagnostic" | "exam";
  confidence?: number;
}): Promise<SessionDetail> {
  return request<SessionDetail>("/sessions", {
    method: "POST",
    body: JSON.stringify({ mode: "guided", ...input }),
  });
}

export function getSession(sessionId: string): Promise<SessionDetail> {
  return request<SessionDetail>(`/sessions/${sessionId}`);
}

export function getSessionGraph(sessionId: string): Promise<CurriculumGraph> {
  return request<CurriculumGraph>(`/sessions/${sessionId}/graph`);
}

export function createAssessment(
  sessionId: string,
  kind: AssessmentKind,
): Promise<Assessment> {
  return request<Assessment>(`/sessions/${sessionId}/assessments`, {
    method: "POST",
    body: JSON.stringify({ kind }),
  });
}

export function submitAssessment(
  sessionId: string,
  assessmentId: string,
  response: string,
  confidence: number,
): Promise<Grading> {
  return request<Grading>(
    `/sessions/${sessionId}/assessments/${assessmentId}/submit`,
    {
      method: "POST",
      body: JSON.stringify({ response, confidence }),
    },
  );
}

export function getReceipt(receiptId: string): Promise<Receipt> {
  return request<Receipt>(`/receipts/${receiptId}`);
}

export function verifyReceipt(receiptId: string): Promise<ReceiptVerify> {
  return request<ReceiptVerify>(`/receipts/${receiptId}/verify`);
}

export interface MessageInput {
  message: string;
  confidence?: number | null;
  intent?: Intent;
}

export function streamMessage(
  sessionId: string,
  input: MessageInput,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(`${API_BASE}/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ intent: "auto", ...input }),
    signal,
  });
}

export async function transcribe(
  audio: Blob,
  filename = "recording.webm",
): Promise<{ transcript: string }> {
  const form = new FormData();
  form.append("file", audio, filename);
  return request<{ transcript: string }>("/voice/stt", {
    method: "POST",
    body: form,
  });
}

export async function synthesize(text: string): Promise<Blob> {
  const response = await fetch(`${API_BASE}/voice/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    throw new ApiError(detailMessage(payload), response.status);
  }
  return response.blob();
}
