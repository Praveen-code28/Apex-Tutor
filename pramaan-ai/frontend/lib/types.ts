export type UUID = string;

export interface Concept {
  id: UUID;
  slug: string;
  title: string;
  subject: string;
  grade: number;
  chapter: string | null;
  description: string;
  difficulty: number;
}

export interface Learner {
  id: UUID;
  display_name: string;
  language: string;
  brier_score: number;
  brier_n: number;
}

export interface Mastery {
  p_known: number;
  composite: number;
  stability: number;
  difficulty: number;
  retrievability: number;
  due_at: string | null;
  last_review: string | null;
  reps: number;
  lapses: number;
  transfer: number | null;
  teachback: number | null;
  brier: number | null;
  confidence: number | null;
  state: number;
}

export interface Turn {
  id: UUID;
  seq: number;
  role: "learner" | "assistant" | string;
  agent: string | null;
  content: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface Session {
  id: UUID;
  status: string;
  mode: string;
  language: string;
  created_at: string;
  learner: Learner;
  concept: Concept;
  mastery: Mastery;
}

export interface SessionDetail extends Session {
  turns: Turn[];
}

export type GraphStatus = "mastered" | "learning" | "available" | "locked" | "current";

export interface GraphNode {
  id: UUID;
  slug: string;
  title: string;
  subject: string;
  chapter: string | null;
  description: string;
  difficulty: number;
  mastery: number;
  p_known: number;
  status: GraphStatus;
  is_current: boolean;
  prereq_met: boolean;
}

export interface GraphEdge {
  id: string;
  source: UUID;
  target: UUID;
  weight: number;
}

export interface CurriculumGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export type Intent = "auto" | "tutor" | "hint" | "assess" | "reflect" | "diagnostic";
export type AssessmentKind = "transfer" | "teach_back";

export interface Citation {
  chunk_id: UUID;
  source: string | null;
  chapter: string | null;
  section: string | null;
  similarity: number;
}

export interface Assessment {
  id: UUID;
  session_id: UUID;
  concept_id: UUID;
  kind: AssessmentKind;
  prompt: string;
  response: string | null;
  score: number | null;
  rubric: Record<string, unknown> | null;
  feedback: string | null;
  confidence: number | null;
  brier: number | null;
  created_at: string;
  graded_at: string | null;
}

export interface ReceiptSummary {
  id: UUID;
  seq: number;
  sha256: string;
  prev_hash: string | null;
  created_at: string;
}

export interface Grading {
  assessment_id: UUID;
  score: number;
  rubric: Record<string, unknown>;
  feedback: string;
  strengths: string[];
  gaps: string[];
  mastery_before: number;
  mastery_after: number;
  hake_gain: number;
  brier: number;
  next_review: string | null;
  receipt: ReceiptSummary | null;
}

export interface Receipt {
  id: UUID;
  session_id: UUID;
  learner: Learner;
  concept: Concept;
  seq: number;
  sha256: string;
  prev_hash: string | null;
  payload: Record<string, unknown>;
  canonical: string;
  created_at: string;
  verify_url: string;
}

export interface ReceiptVerifyRow {
  receipt_id: UUID;
  seq: number;
  expected: string;
  actual: string;
  prev_ok: boolean;
  seq_ok: boolean;
  valid: boolean;
}

export interface ReceiptVerify {
  receipt_id: UUID;
  valid: boolean;
  chain_valid: boolean;
  checked: number;
  rows: ReceiptVerifyRow[];
}

export interface Analytics {
  mastery_before: number;
  mastery_after: number;
  p_known: number;
  bkt_prior: number;
  bkt_posterior: number;
  hake_gain: number;
  brier: number;
  confidence: number;
  rating: number;
  lapsed: boolean;
  stability: number;
  difficulty: number;
  retrievability: number;
  interval_days: number;
  next_review: string;
  fsrs_state: number;
  reps: number;
  lapses: number;
}

export interface StreamDone {
  session_id: UUID;
  message_id: UUID;
  seq: number;
  final: {
    intent: string | null;
    citations: Citation[];
    analytics: Partial<Analytics>;
    degraded: string[];
    mastery: Mastery | null;
  };
}

export type StreamEvent =
  | { type: "open"; session_id: UUID }
  | { type: "node"; node: string; status: "start" | "end"; [key: string]: unknown }
  | { type: "token"; text: string }
  | { type: "citations"; items: Citation[]; embedding_model?: string | null }
  | { type: "critique"; leaked: boolean; attempts?: number; [key: string]: unknown }
  | { type: "diagnostic"; focus: string; mastery: number }
  | { type: "grading"; assessment: Record<string, unknown> }
  | ({ type: "analytics" } & Analytics)
  | { type: "error"; message: string }
  | { type: "done" } & StreamDone;
