"use client";

/** Agent mutations used by dashboard components. */

import { requestJson } from "./client-http";
import type { Agent, PassportIssue } from "./types";

export type CreateAgentInput = {
  name: string;
  description: string | null;
  scopes: string[];
  currency: string;
  spend_limit_per_tx_minor: number;
  spend_limit_daily_minor: number;
  spend_limit_monthly_minor: number;
  requires_hitl: boolean;
};

export async function createAgent(input: CreateAgentInput): Promise<Agent> {
  return requestJson<Agent>("/api/agents", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function issuePassport(agentId: string): Promise<PassportIssue> {
  return requestJson<PassportIssue>(`/api/agents/${agentId}/passport`, {
    method: "POST",
  });
}

export async function revokeAgent(agentId: string): Promise<void> {
  await requestJson<unknown>(`/api/agents/${agentId}/revoke`, {
    method: "POST",
    body: JSON.stringify({ reason: "revoked from dashboard" }),
  });
}

export async function logout(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST", cache: "no-store" });
}
