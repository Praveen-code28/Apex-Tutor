export const WORKFLOW_STAGES = [
  "Request",
  "Decision",
  "Approval",
  "Execution",
] as const;

/**
 * The four stages of a workflow.
 *
 * This is a sequence, but it is not a numbered list: only the stage the thread
 * currently sits in is marked. Everything else stays quiet.
 */
export function WorkflowStage({
  current,
  note,
}: {
  current: number;
  note?: string;
}) {
  const currentLabel = current >= 0 ? WORKFLOW_STAGES[current] : null;

  return (
    <div className="border-y border-rule">
      <ol
        aria-label="Workflow stage"
        className="flex flex-wrap items-stretch gap-x-3 gap-y-1 py-2"
      >
        {WORKFLOW_STAGES.map((stage, index) => {
          const active = index === current;
          return (
            <li
              key={stage}
              aria-current={active ? "step" : undefined}
              className={`flex items-center gap-2 px-1 py-1 ${
                active
                  ? "text-ink font-medium"
                  : "text-slate"
              } relative`}
            >
              <span className="type-small">{stage}</span>
              {index < WORKFLOW_STAGES.length - 1 ? (
                <span
                  aria-hidden
                  className={`type-small transition-colors ${
                    active ? "text-ink" : "text-slate"
                  }`}
                >
                  {"\u2192"}
                </span>
              ) : null}
              {active && (
                <span
                  className="absolute bottom-[-2px] left-0 right-0 h-0.5 bg-ink"
                  aria-hidden
                />
              )}
            </li>
          );
        })}
      </ol>
      <p className="sr-only" aria-live="polite">
        {currentLabel ? `Current stage: ${currentLabel}.` : "No stage yet."}
        {note ? ` ${note}` : ""}
      </p>
    </div>
  );
}