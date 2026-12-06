"use client";

import { useEffect, useRef, useState } from "react";

import { ConfidenceSlider } from "@/components/ConfidenceSlider";
import { MarkdownMath } from "@/components/MarkdownMath";
import { SpeakButton } from "@/components/SpeakButton";
import { VoiceMic } from "@/components/VoiceMic";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Compass,
  Loader,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
} from "@/components/icons";
import { readTutorStream } from "@/lib/sse";
import { pct } from "@/lib/format";
import type {
  Citation,
  Intent,
  Mastery,
  SessionDetail,
  StreamEvent,
  Turn,
} from "@/lib/types";

interface ChatMessage {
  id: string;
  role: "learner" | "assistant";
  agent: string | null;
  content: string;
  citations?: Citation[];
  confidence?: number | null;
}

interface ChatPanelProps {
  session: SessionDetail;
  onMastery: (mastery: Mastery) => void;
  onDegraded: (flags: string[]) => void;
}

const AGENT_LABEL: Record<string, string> = {
  tutor: "Tutor",
  socratic: "Socratic coach",
  diagnostic: "Diagnostic",
  assessment: "Assessment",
  motivation: "Motivation",
  analytics: "Analytics",
  triage: "Triage",
};

const INTENTS: Array<{ id: Intent; label: string }> = [
  { id: "auto", label: "Auto" },
  { id: "hint", label: "Hint" },
  { id: "diagnostic", label: "Diagnose" },
  { id: "reflect", label: "Reflect" },
];

const SUGGESTIONS = [
  "I remember the formula but freeze on the first step.",
  "Give me a hint without telling me the answer.",
  "Why does the discriminant matter?",
];

function fromTurns(turns: Turn[]): ChatMessage[] {
  return turns
    .filter((turn) => turn.role === "learner" || turn.role === "assistant")
    .map((turn) => ({
      id: turn.id,
      role: turn.role as "learner" | "assistant",
      agent: turn.agent,
      content: turn.content,
      confidence:
        typeof turn.metadata?.confidence === "number"
          ? (turn.metadata.confidence as number)
          : null,
      citations: Array.isArray(turn.metadata?.citations)
        ? (turn.metadata.citations as Citation[])
        : undefined,
    }));
}

function mergePipeline(
  pipeline: Record<string, "start" | "end">,
  node: string,
  status: "start" | "end",
): Record<string, "start" | "end"> {
  return { ...pipeline, [node]: status };
}

export function ChatPanel({ session, onMastery, onDegraded }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => fromTurns(session.turns));
  const [input, setInput] = useState("");
  const [intent, setIntent] = useState<Intent>("auto");
  const [confidence, setConfidence] = useState(0.55);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [pipeline, setPipeline] = useState<Record<string, "start" | "end">>({});
  const [citations, setCitations] = useState<Citation[]>([]);
  const [critique, setCritique] = useState<{ leaked: boolean; attempts?: number } | null>(null);
  const [degraded, setDegraded] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const draftRef = useRef("");
  const citationsRef = useRef<Citation[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages, draft, pipeline]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  async function sendMessage(raw?: string) {
    const text = (raw ?? input).trim();
    if (!text || busy) return;

    setInput("");
    setError(null);
    setBusy(true);
    setDraft("");
    setCitations([]);
    citationsRef.current = [];
    setCritique(null);
    setPipeline({});
    draftRef.current = "";

    setMessages((previous) => [
      ...previous,
      {
        id: `learner-${Date.now()}`,
        role: "learner",
        agent: null,
        content: text,
        confidence,
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    let finalized = false;

    const finish = (content: string, flags: string[], agent = "tutor") => {
      if (!content.trim()) return;
      setMessages((previous) => [
        ...previous,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          agent,
          content: content.trim(),
          citations: citationsRef.current,
        },
      ]);
      setDegraded(flags);
      onDegraded(flags);
      finalized = true;
    };

    try {
      await readTutorStream(
        session.id,
        { message: text, confidence, intent },
        {
          onEvent: (event: StreamEvent) => {
            switch (event.type) {
              case "token":
                draftRef.current += event.text;
                setDraft(draftRef.current);
                break;
              case "node":
                setPipeline((previous) =>
                  mergePipeline(previous, String(event.node), event.status),
                );
                break;
              case "citations":
                citationsRef.current = event.items ?? [];
                setCitations(event.items ?? []);
                break;
              case "critique":
                setCritique({ leaked: Boolean(event.leaked), attempts: event.attempts });
                break;
              case "done": {
                const flags = event.final.degraded ?? [];
                if (event.final.mastery) onMastery(event.final.mastery);
                finish(
                  draftRef.current,
                  flags,
                  event.final.intent ?? "tutor",
                );
                setDraft("");
                draftRef.current = "";
                break;
              }
              case "error":
                setError(event.message);
                break;
              default:
                break;
            }
          },
        },
        controller.signal,
      );
      if (!finalized && draftRef.current.trim()) {
        finish(draftRef.current, ["stream:incomplete"]);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError((err as Error).message || "The tutor stream failed.");
      }
    } finally {
      setBusy(false);
      setDraft("");
      draftRef.current = "";
      abortRef.current = null;
      inputRef.current?.focus();
    }
  }

  function stopStream() {
    abortRef.current?.abort();
  }

  const nodes = Object.keys(pipeline);
  const orderedNodes = ["triage", ...nodes.filter((node) => node !== "triage")];

  return (
    <section className="surface flex min-h-0 flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-teal" />
          </span>
          <h2 className="wordmark text-lg">Tutor room</h2>
        </div>
        <div className="flex items-center gap-2">
          {degraded.length > 0 && (
            <span className="pill border-saffron/40 text-saffron" title={degraded.join(", ")}>
              <AlertTriangle className="h-3 w-3" /> degraded
            </span>
          )}
          <span className="pill">{intent === "auto" ? "guided" : intent}</span>
        </div>
      </header>

      <div ref={scrollRef} className="chat-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="space-y-4">
          {messages.length === 0 && !draft && (
            <div className="animate-fade rounded-xl border border-dashed border-line bg-ink-2/40 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-parchment">
                <Compass className="h-4 w-4 text-saffron" />
                Start from what you remember
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                The tutor will not hand over the answer. It will find the weakest
                prerequisite first, then ask the smallest next question.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="btn btn-ghost !px-2.5 !py-1.5 !text-[0.72rem]"
                    onClick={() => sendMessage(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((message) => (
            <article
              key={message.id}
              className={`flex gap-2.5 ${message.role === "learner" ? "justify-end" : "justify-start"}`}
            >
              {message.role === "assistant" && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-ink-2">
                  <Sparkles className="h-3.5 w-3.5 text-saffron" />
                </div>
              )}
              <div
                className={`max-w-[86%] rounded-xl border px-3.5 py-2.5 ${
                  message.role === "learner"
                    ? "border-saffron/30 bg-saffron/[0.08]"
                    : "border-line-soft bg-ink-2/70"
                }`}
              >
                {message.role === "assistant" && (
                  <div className="mb-1.5 flex items-center justify-between gap-3">
                    <span className="eyebrow text-[0.58rem]">
                      {AGENT_LABEL[message.agent ?? ""] ?? "Tutor"}
                    </span>
                    <SpeakButton text={message.content} />
                  </div>
                )}
                {message.role === "learner" && message.confidence != null && (
                  <p className="mb-1 text-right font-mono text-[0.58rem] uppercase tracking-wider text-saffron/80">
                    confidence {pct(message.confidence)}
                  </p>
                )}
                <MarkdownMath text={message.content} tone="dark" />

                {message.citations && message.citations.length > 0 && (
                  <details className="mt-2 border-t border-line-soft pt-2">
                    <summary className="cursor-pointer text-[0.65rem] uppercase tracking-wider text-muted">
                      {message.citations.length} curriculum source
                      {message.citations.length === 1 ? "" : "s"}
                    </summary>
                    <ul className="mt-1.5 space-y-1">
                      {message.citations.map((citation) => (
                        <li
                          key={citation.chunk_id}
                          className="flex items-center justify-between gap-2 text-[0.68rem] text-muted"
                        >
                          <span className="truncate">
                            {citation.chapter} · {citation.section}
                          </span>
                          <span className="font-mono text-teal">
                            {pct(citation.similarity)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </article>
          ))}

          {(busy || draft) && (
            <article className="flex justify-start gap-2.5">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-ink-2">
                <Sparkles className="h-3.5 w-3.5 animate-pulse text-saffron" />
              </div>
              <div className="max-w-[86%] rounded-xl border border-line-soft bg-ink-2/70 px-3.5 py-2.5">
                {orderedNodes.length > 0 && (
                  <div className="mb-2 flex flex-wrap items-center gap-1">
                    {orderedNodes.map((node, index) => {
                      const status = pipeline[node];
                      return (
                        <span key={node} className="flex items-center gap-1">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[0.56rem] uppercase tracking-wider ${
                              status === "end"
                                ? "border-teal/40 bg-teal/10 text-teal"
                                : "border-saffron/50 bg-saffron/10 text-saffron"
                            }`}
                          >
                            {status === "end" ? (
                              <Check className="h-2.5 w-2.5" />
                            ) : (
                              <Loader className="h-2.5 w-2.5" />
                            )}
                            {node}
                          </span>
                          {index < orderedNodes.length - 1 && (
                            <ArrowRight className="h-2.5 w-2.5 text-line" />
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
                <p className={`prose-tutor ${busy ? "stream-caret" : ""}`}>
                  {draft || "Consulting the curriculum…"}
                </p>
                {critique && (
                  <p
                    className={`mt-2 flex items-center gap-1.5 text-[0.62rem] ${
                      critique.leaked ? "text-rose" : "text-teal"
                    }`}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    {critique.leaked
                      ? `Critic blocked ${critique.attempts ?? 1} leaked draft${(critique.attempts ?? 1) === 1 ? "" : "s"}`
                      : "Critic cleared the draft before tokens"}
                  </p>
                )}
              </div>
            </article>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2.5 text-xs leading-relaxed text-rose">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="flex-1">
                {error}
                <button
                  type="button"
                  className="ml-2 underline decoration-rose/50"
                  onClick={() => setError(null)}
                >
                  dismiss
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="safe-bottom border-t border-line-soft bg-panel/80 px-3 pt-3">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {INTENTS.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={busy}
              onClick={() => setIntent(option.id)}
              className={`rounded-full border px-2.5 py-1 text-[0.65rem] font-medium transition ${
                intent === option.id
                  ? "border-saffron/60 bg-saffron/15 text-saffron"
                  : "border-line-soft text-muted hover:text-parchment"
              }`}
            >
              {option.label}
            </button>
          ))}
          <span className="ml-auto font-mono text-[0.58rem] uppercase tracking-wider text-muted">
            Enter to send · Shift+Enter for line
          </span>
        </div>

        <div className="mb-2">
          <ConfidenceSlider
            value={confidence}
            onChange={setConfidence}
            disabled={busy}
            compact
          />
        </div>

        <div className="flex items-end gap-2 pb-2">
          <VoiceMic
            disabled={busy}
            onTranscript={(transcript) =>
              setInput((previous) => (previous ? `${previous} ${transcript}` : transcript))
            }
          />
          <textarea
            ref={inputRef}
            className="field min-h-[44px] max-h-32 flex-1 resize-none py-2.5"
            rows={2}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void sendMessage();
              }
            }}
            placeholder="Ask for a hint, explain your reasoning, or say what you remember…"
            aria-label="Message the tutor"
          />
          {busy ? (
            <button
              type="button"
              className="btn btn-ghost h-11 w-11 !rounded-xl !p-0"
              onClick={stopStream}
              aria-label="Stop generating"
            >
              <Square className="h-4 w-4 text-rose" />
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary h-11 w-11 !rounded-xl !p-0"
              onClick={() => sendMessage()}
              disabled={!input.trim()}
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
