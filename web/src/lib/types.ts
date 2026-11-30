/** Server-side API types mirroring the FastAPI response models. */

export type User = {
  id: string;
  email: string;
  display_name: string;
  status: "pending" | "active" | "suspended" | "deactivated";
  is_superadmin: boolean;
  email_verified_at: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
};

export type MeResponse = {
  user: User;
  credential_count: number;
};

export type SessionResponse = {
  user: User;
  expires_at: string;
};

export type Agent = {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  status: "active" | "suspended" | "revoked";
  key_algorithm: string;
  key_id: string;
  key_fingerprint: string;
  public_key_jwk: Record<string, string>;
  passport_version: string;
  passport_issued_at: string;
  key_created_at: string;
  key_rotated_at: string | null;
  key_expires_at: string | null;
  revoked_at: string | null;
  scopes: string[];
  currency: string;
  spend_limit_per_tx_minor: number;
  spend_limit_daily_minor: number;
  spend_limit_monthly_minor: number;
  requires_hitl: boolean;
  // Treasury wallet counters (Phase 4). A ceiling of 0 means "unlimited".
  budget_balance_minor: number;
  budget_spent_daily_minor: number;
  budget_spent_monthly_minor: number;
  budget_last_reset_daily: string | null;
  budget_last_reset_monthly: string | null;
  created_at: string;
  updated_at: string;
};

export type AgentList = {
  items: Agent[];
  page: { limit: number; offset: number; total: number };
};

export type Wallet = {
  agent_id: string;
  currency: string;
  balance_minor: number;
  spent_daily_minor: number;
  spent_monthly_minor: number;
  limit_per_tx_minor: number;
  limit_daily_minor: number;
  limit_monthly_minor: number;
  last_reset_daily: string | null;
  last_reset_monthly: string | null;
};

export type PassportIssue = {
  token: string;
  token_type: "agent-passport+jwt";
  key_id: string;
  issued_at: string;
  expires_at: string;
  expires_in: number;
  claims: {
    sub: string;
    jti: string;
    scopes: string[];
    exp: number;
    [key: string]: unknown;
  };
};

export type ApiErrorBody = {
  detail?:
    | { code?: string; message?: string }
    | string
    | { msg?: string; loc?: (string | number)[] }[];
};

/* --- Treasury observability ------------------------------------------------ */

export type AuditOutcome = "allow" | "deny" | "error";

export type AuditActorType = "user" | "agent" | "system";

/** One row of the append-only ledger. */
export type AuditLogEntry = {
  id: string;
  sequence: number;
  event_type: string;
  outcome: AuditOutcome;
  reason_code: string | null;
  actor_type: AuditActorType;

  agent_id: string | null;
  actor_user_id: string | null;
  passport_key_id: string | null;
  signature_verified: boolean | null;

  trace_id: string | null;
  request_id: string | null;
  idempotency_key: string | null;

  http_method: string | null;
  path: string | null;
  route: string | null;
  status_code: number | null;
  latency_ms: number | null;
  source_ip: string | null;
  user_agent: string | null;

  policy_id: string | null;
  policy_version: number | null;
  tool_name: string | null;
  tool_provider: string | null;

  amount_minor: number | null;
  currency: string | null;
  balance_before_minor: number | null;
  balance_after_minor: number | null;
  ledger_entry_id: string | null;
  stripe_authorization_id: string | null;
  payment_status: string | null;

  request_payload: Record<string, unknown> | null;
  response_summary: Record<string, unknown> | null;

  prev_hash: string | null;
  entry_hash: string;
  created_at: string;
};

export type AuditLogList = {
  items: AuditLogEntry[];
  page: { limit: number; offset: number; total: number };
};

/* --- Workflow observability ------------------------------------------------ */

export type WorkflowStatus = "running" | "paused" | "completed" | "failed";

/** One workflow thread in the owner's history. */
export type WorkflowListItem = {
  thread_id: string;
  run_id: string;
  agent_id: string;
  agent_name: string;
  status: string;
  current_step: string;
  title: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
};

export type WorkflowList = {
  items: WorkflowListItem[];
  page: { limit: number; offset: number; total: number };
};

/** The question a human has to answer before a tool may run. */
export type HitLContext = {
  action: string;
  description: string;
  parameters: Record<string, unknown>;
  risk_level: "low" | "medium" | "high" | "critical";
  suggested_action: "approve" | "reject";
};

/** A snapshot of the LangGraph state for one thread. */
export type WorkflowState = {
  thread_id: string;
  run_id: string;
  status: WorkflowStatus;
  current_step: string;
  messages: Record<string, unknown>[];
  tool_results: Record<string, unknown>[];
  hitl_required: boolean;
  hitl_context: HitLContext | null;
  hitl_approved: boolean | null;
  hitl_rejection_reason: string | null;
  pending_interrupt: Record<string, unknown> | null;
  error: string | null;
  metadata: Record<string, unknown>;
};

/** The payload of the ``interrupt`` SSE event. */
export type WorkflowInterrupt = {
  type?: string;
  cost_minor?: number;
  context?: HitLContext;
  [key: string]: unknown;
};

export type WorkflowStartResponse = {
  thread_id: string;
  run_id: string;
  status: WorkflowStatus;
  current_step: string;
  hitl_required: boolean;
  hitl_context: HitLContext | null;
  pending_interrupt: Record<string, unknown> | null;
};
