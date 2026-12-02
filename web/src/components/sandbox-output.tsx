import { formatMoney } from "@/lib/format";
import type { WorkflowState } from "@/lib/types";

import type { SealPhase } from "./seal-panel";

function firstResult(
  state: WorkflowState | null,
): Record<string, unknown> | null {
  if (!state) return null;
  for (const item of state.tool_results) {
    const result = item?.result;
    if (result && typeof result === "object" && !Array.isArray(result)) {
      return result as Record<string, unknown>;
    }
  }
  return null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * The sandbox panel. It shows what the E2B run actually returned and nothing
 * before that: no sample output, no invented exit status.
 */
export function SandboxOutput({
  state,
  phase,
  threadId,
}: {
  state: WorkflowState | null;
  phase: SealPhase;
  threadId: string | null;
}) {
  const result = firstResult(state);
  const stdout = asString(result?.stdout);
  const stderr = asString(result?.stderr);
  const resultError = asString(result?.error);
  const executionMs =
    typeof result?.execution_time_ms === "number"
      ? result.execution_time_ms
      : null;
  const balanceAfter =
    typeof result?.balance_after_minor === "number"
      ? formatMoney(
          result.balance_after_minor,
          asString(result?.currency) || "USD",
        )
      : null;

  const waiting =
    threadId !== null && !result && phase !== "rejected" && phase !== "failed";

  return (
    <section
      data-testid="sandbox-output"
      aria-labelledby="sandbox-heading"
      className="border border-rule bg-chalk"
    >
      <div className="panel-inner flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="sandbox-heading" className="type-ui font-medium text-ink">
          Sandbox output
        </h3>
        <span className="nums type-small text-slate">
          {executionMs !== null && executionMs > 0
            ? `${executionMs} ms`
            : threadId
              ? "E2B microVM"
              : "No thread selected"}
        </span>
      </div>

      <div className="border-t border-rule panel-inner space-y-2">
        {!state && !threadId ? (
          <p className="type-small text-slate">
            Output appears here after the sandbox runs. E2B provides the
            microVM.
          </p>
        ) : null}

        {waiting ? (
          <p className="type-small text-slate">
            {phase === "sealed"
              ? "Waiting for the treasury and sandbox. The debit is written first."
              : "The workflow is running. Output appears when the tool returns."}
          </p>
        ) : null}

        {result ? (
          <div className="space-y-2">
            {stdout ? (
              <pre className="max-h-16 overflow-auto whitespace-pre-wrap break-words type-small leading-relaxed text-ink">
                <code>{stdout}</code>
              </pre>
            ) : null}
            {stderr ? (
              <pre className="max-h-12 overflow-auto whitespace-pre-wrap break-words type-small leading-relaxed text-seal">
                <code>{stderr}</code>
              </pre>
            ) : null}
            {!stdout && !stderr && !resultError ? (
              <p className="type-small text-slate">
                The sandbox returned no output.
              </p>
            ) : null}
            {resultError ? (
              <>
                {balanceAfter ? (
                  <p className="type-small text-seal">
                    The sandbox refused the run. The debit is already in the
                    ledger.
                  </p>
                ) : null}
                <p className="type-small text-seal">{resultError}</p>
              </>
            ) : null}
            {balanceAfter ? (
              <p className="nums type-small text-slate">
                Balance after debit: <span className="text-ink">{balanceAfter}</span>
              </p>
            ) : null}
          </div>
        ) : null}

        {!result && phase === "rejected" ? (
          <p className="type-small text-slate">
            The request was rejected, so the sandbox did not run.
          </p>
        ) : null}

        {!result && phase === "failed" && state?.error ? (
          <p className="type-small text-seal">{state.error}</p>
        ) : null}
      </div>
    </section>
  );
}
