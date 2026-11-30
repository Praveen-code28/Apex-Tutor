"use client";

/** Typed calls to the observability endpoints exposed by the BFF. */

import { requestJson } from "./client-http";
import type {
  AgentList,
  AuditLogList,
  Wallet,
  WorkflowList,
  WorkflowState,
} from "./types";

export async function fetchAgents(): Promise<AgentList> {
  return requestJson<AgentList>("/api/agents?limit=100", { method: "GET" });
}

export async function fetchWallet(agentId: string): Promise<Wallet> {
  return requestJson<Wallet>(`/api/agents/${agentId}/wallet`, { method: "GET" });
}

export async function creditWallet(
  agentId: string,
  amountMinor: number,
  reason: string,
): Promise<Wallet> {
  return requestJson<Wallet>(`/api/agents/${agentId}/wallet/credit`, {
    method: "POST",
    body: JSON.stringify({ amount_minor: amountMinor, reason }),
  });
}

export async function fetchAuditLogs(limit = 25): Promise<AuditLogList> {
  return requestJson<AuditLogList>(`/api/audit-logs?limit=${limit}`, {
    method: "GET",
  });
}

export async function fetchWorkflows(limit = 25): Promise<WorkflowList> {
  return requestJson<WorkflowList>(`/api/workflows?limit=${limit}`, {
    method: "GET",
  });
}

export async function fetchWorkflowState(threadId: string): Promise<WorkflowState> {
  return requestJson<WorkflowState>(`/api/workflows/${threadId}/state`, {
    method: "GET",
  });
}

export async function resumeWorkflow(
  threadId: string,
  approved: boolean,
  rejectionReason?: string,
): Promise<WorkflowState> {
  return requestJson<WorkflowState>(`/api/workflows/${threadId}/resume`, {
    method: "POST",
    body: JSON.stringify({
      approved,
      rejection_reason: rejectionReason ?? null,
      reviewer_notes: "decided from the dashboard",
    }),
  });
}
