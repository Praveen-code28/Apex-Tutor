import { formatRelative } from "./format";
import type { Concept, CurriculumGraph, GraphNode, GraphStatus, Grading } from "./types";

/* ── graph helpers ───────────────────────────────────────────── */

export type ApexTone = "mastered" | "active" | "locked";

/**
 * The light flow maps RT-BKT mastery to three visual states:
 * emerald (>= 0.85), violet (active / unlocked), stone (locked).
 */
export function toneOf(node: GraphNode): ApexTone {
  if (node.mastery >= 0.85 || node.status === "mastered") return "mastered";
  if (node.status === "locked") return "locked";
  return "active";
}

export function toneLabel(node: GraphNode): string {
  const tone = toneOf(node);
  if (tone === "mastered") return "Mastered";
  if (tone === "locked") return "Locked";
  if (node.is_current || node.status === "current") return "Currently Learning";
  if (node.status === "learning") return "In Progress";
  return "Ready";
}

export interface OrderedNode extends GraphNode {
  depth: number;
}

/** Stable depth-first-ish ordering for the curriculum stepper and graph canvas. */
export function orderGraphNodes(graph: CurriculumGraph | null | undefined): OrderedNode[] {
  if (!graph || graph.nodes.length === 0) return [];

  const incoming = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  for (const node of graph.nodes) {
    incoming.set(node.id, 0);
    adjacency.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (!adjacency.has(edge.source) || !incoming.has(edge.target)) continue;
    adjacency.get(edge.source)!.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }

  const depths = new Map<string, number>();
  const queue = graph.nodes.filter((node) => (incoming.get(node.id) ?? 0) === 0).map((node) => node.id);
  for (const id of queue) depths.set(id, 0);

  let guard = 0;
  while (queue.length && guard < graph.nodes.length * 6) {
    guard += 1;
    const id = queue.shift()!;
    const depth = depths.get(id) ?? 0;
    for (const next of adjacency.get(id) ?? []) {
      depths.set(next, Math.max(depths.get(next) ?? 0, depth + 1));
      const remaining = (incoming.get(next) ?? 1) - 1;
      incoming.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  return graph.nodes
    .map((node) => ({ ...node, depth: depths.get(node.id) ?? 0 }))
    .sort((a, b) => a.depth - b.depth || a.title.localeCompare(b.title));
}

export function directPrereqs(
  graph: CurriculumGraph | null | undefined,
  currentId: string | null | undefined,
): OrderedNode[] {
  if (!graph || !currentId) return [];
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const ordered = orderGraphNodes(graph);
  const prereqIds = new Set(
    graph.edges.filter((edge) => edge.target === currentId).map((edge) => edge.source),
  );
  return ordered.filter((node) => prereqIds.has(node.id) && byId.has(node.id));
}

/** Focus a small window around the active node for the left stepper. */
export function stepperWindow(nodes: OrderedNode[], currentId: string | null | undefined, size = 5) {
  if (nodes.length <= size) return nodes;
  const active = nodes.findIndex((node) => node.id === currentId);
  if (active === -1) return nodes.slice(0, size);
  const start = Math.max(0, Math.min(nodes.length - size, active - 2));
  return nodes.slice(start, start + size);
}

export function statusDotClass(status: GraphStatus): string {
  switch (status) {
    case "mastered":
      return "bg-apex-primary";
    case "current":
    case "learning":
      return "bg-apex-secondary";
    case "available":
      return "bg-apex-outline";
    default:
      return "bg-apex-surface-high";
  }
}

/* ── concept / probe helpers ─────────────────────────────────── */

export function resolveConcept(concepts: Concept[], goal: string): Concept | null {
  if (concepts.length === 0) return null;
  const query = goal
    .toLowerCase()
    .replace(/^master\s+/, "")
    .replace(/[^a-z0-9 ]/g, "")
    .trim();
  if (query) {
    const exact = concepts.find(
      (concept) =>
        concept.title.toLowerCase() === query ||
        concept.slug.replace(/_/g, " ") === query,
    );
    if (exact) return exact;
    const partial = concepts.find(
      (concept) =>
        query.includes(concept.title.toLowerCase()) ||
        concept.title.toLowerCase().includes(query) ||
        query.includes(concept.slug.replace(/_/g, " ")),
    );
    if (partial) return partial;
  }
  return (
    concepts.find((concept) => concept.slug === "arithmetic_progressions") ??
    concepts.find((concept) => concept.slug === "quadratic_equations") ??
    concepts[0]
  );
}

export interface ProbeChoice {
  id: string;
  label: string;
}

export interface ProbeQuestion {
  id: string;
  prompt: string;
  formula?: string;
  choices: ProbeChoice[];
}

const AP_PROBES: ProbeQuestion[] = [
  {
    id: "ap-1",
    prompt: "In the sequence 3, 7, 11, 15, … what is the common difference d?",
    formula: "aₙ = a₁ + (n − 1) · d",
    choices: [
      { id: "a", label: "d = 3" },
      { id: "b", label: "d = 4" },
      { id: "c", label: "d = 7" },
      { id: "d", label: "d = 11" },
    ],
  },
  {
    id: "ap-2",
    prompt: "Using the same sequence, what is the 12th term?",
    formula: "a₁₂ = 3 + (12 − 1) · 4",
    choices: [
      { id: "a", label: "44" },
      { id: "b", label: "47" },
      { id: "c", label: "48" },
      { id: "d", label: "51" },
    ],
  },
  {
    id: "ap-3",
    prompt: "A new sequence has a₁ = 10 and a₆ = 35. What is the common difference d?",
    formula: "a₆ = a₁ + 5 · d",
    choices: [
      { id: "a", label: "d = 5" },
      { id: "b", label: "d = 6" },
      { id: "c", label: "d = 7" },
      { id: "d", label: "d = 25" },
    ],
  },
];

const QUADRATIC_PROBES: ProbeQuestion[] = [
  {
    id: "qe-1",
    prompt: "Which expression is the standard form of a quadratic equation?",
    formula: "ax² + bx + c = 0",
    choices: [
      { id: "a", label: "ax + b = 0" },
      { id: "b", label: "ax² + bx + c = 0, a ≠ 0" },
      { id: "c", label: "a / x + b = 0" },
      { id: "d", label: "a²x + b = 0" },
    ],
  },
  {
    id: "qe-2",
    prompt: "For x² + 5x + 6 = 0, which factorisation is correct?",
    choices: [
      { id: "a", label: "(x + 1)(x + 6)" },
      { id: "b", label: "(x + 2)(x + 3)" },
      { id: "c", label: "(x − 2)(x − 3)" },
      { id: "d", label: "(x + 5)(x + 1)" },
    ],
  },
  {
    id: "qe-3",
    prompt: "If the discriminant b² − 4ac is negative, how many real roots are there?",
    formula: "D = b² − 4ac",
    choices: [
      { id: "a", label: "No real roots" },
      { id: "b", label: "Exactly one real root" },
      { id: "c", label: "Two distinct real roots" },
      { id: "d", label: "Infinitely many real roots" },
    ],
  },
];

function genericProbes(title: string): ProbeQuestion[] {
  return [
    {
      id: "gen-1",
      prompt: `Which statement best matches your starting point with ${title}?`,
      choices: [
        { id: "a", label: "I can explain it to someone else" },
        { id: "b", label: "I recognise it but freeze on the steps" },
        { id: "c", label: "I have seen it, but I cannot use it yet" },
        { id: "d", label: "It is completely new to me" },
      ],
    },
    {
      id: "gen-2",
      prompt: `When a ${title} problem looks unfamiliar, what do you do first?`,
      choices: [
        { id: "a", label: "Write down what is given and what is asked" },
        { id: "b", label: "Look for a formula to plug into" },
        { id: "c", label: "Guess and check a few values" },
        { id: "d", label: "Ask for a hint right away" },
      ],
    },
    {
      id: "gen-3",
      prompt: `How would you test whether you really understand ${title}?`,
      choices: [
        { id: "a", label: "Solve a new word problem without help" },
        { id: "b", label: "Repeat the definition from memory" },
        { id: "c", label: "Copy a worked example accurately" },
        { id: "d", label: "Watch someone else solve it" },
      ],
    },
  ];
}

export function getProbeQuestions(concept: Concept | null): ProbeQuestion[] {
  if (!concept) return genericProbes("this concept");
  if (concept.slug === "arithmetic_progressions") return AP_PROBES;
  if (concept.slug === "quadratic_equations") return QUADRATIC_PROBES;
  return genericProbes(concept.title);
}

/* ── rubric helpers ──────────────────────────────────────────── */

export interface RubricCriterion {
  key: string;
  label: string;
  description: string;
  score: number | null;
  met: boolean;
}

const CRITERIA: Array<{ key: string; label: string; description: string; scoreKey: string }> = [
  {
    key: "causal",
    label: "Causal Fidelity",
    description: "Explains why the rule works",
    scoreKey: "reasoning",
  },
  {
    key: "intuition",
    label: "Plain-Language Intuition",
    description: "Uses a concrete analogy, not jargon",
    scoreKey: "clarity",
  },
  {
    key: "boundary",
    label: "Boundary Cases",
    description: "Checks an edge case or limitation",
    scoreKey: "transfer",
  },
  {
    key: "circularity",
    label: "Zero Circularity",
    description: "Avoids defining terms with themselves",
    scoreKey: "accuracy",
  },
];

export function rubricCriteria(rubric: Record<string, unknown> | null | undefined): RubricCriterion[] {
  return CRITERIA.map((criterion) => {
    const raw = rubric?.[criterion.scoreKey];
    const score = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    return {
      key: criterion.key,
      label: criterion.label,
      description: criterion.description,
      score,
      met: (score ?? 0) >= 60,
    };
  });
}

export function metCount(criteria: RubricCriterion[]): number {
  return criteria.filter((criterion) => criterion.met).length;
}

/* ── generic safety helpers ──────────────────────────────────── */

export type JsonRecord = Record<string, unknown>;

export function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}

export function textValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function signedPercent(value: number | null | undefined, fraction = true): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const percent = fraction ? value * 100 : value;
  return `${percent >= 0 ? "+" : ""}${Math.round(percent)}%`;
}

export function percent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

export function reviewLabel(receipt: { mastery?: JsonRecord } | null): string {
  const iso = textValue(receipt?.mastery?.next_review);
  if (!iso) return "Review not scheduled";
  return `Next FSRS Review: ${formatRelative(iso)}`;
}

export function strongestEvidence(grading: Grading | null): string[] {
  if (!grading) return [];
  const fromRubric = Array.isArray(grading.rubric.strengths)
    ? (grading.rubric.strengths as unknown[]).filter(
        (item): item is string => typeof item === "string",
      )
    : [];
  if (fromRubric.length > 0) return fromRubric.slice(0, 3);
  return grading.strengths.slice(0, 3);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
