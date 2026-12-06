"use client";

import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useEffect, useMemo } from "react";

import { Award, Lock, X, Zap } from "@/components/icons";
import { orderGraphNodes, toneOf, type ApexTone } from "@/lib/apex";
import type { CurriculumGraph, GraphNode } from "@/lib/types";

interface ApexNodeData extends Record<string, unknown> {
  node: GraphNode;
  tone: ApexTone;
  label: string;
}

type ApexFlowNode = Node<ApexNodeData, "apexConcept">;

const TONE_STYLE: Record<
  ApexTone,
  { card: string; eyebrow: string; bar: string; dot: string; label: string }
> = {
  mastered: {
    card: "border-apex-primary/35 bg-apex-primary-container",
    eyebrow: "text-apex-on-primary-container",
    bar: "bg-apex-primary",
    dot: "bg-apex-primary",
    label: "Mastered",
  },
  active: {
    card: "border-apex-secondary/35 bg-apex-secondary-container",
    eyebrow: "text-apex-on-secondary-container",
    bar: "bg-apex-secondary",
    dot: "bg-apex-secondary",
    label: "Active",
  },
  locked: {
    card: "border-apex-outline-variant bg-apex-surface-low",
    eyebrow: "text-apex-on-surface-variant",
    bar: "bg-apex-outline",
    dot: "bg-apex-outline",
    label: "Locked",
  },
};

function toneLabelFor(node: GraphNode, tone: ApexTone): string {
  if (node.is_current || node.status === "current") return "You are here";
  if (tone === "mastered") return "Mastered";
  if (tone === "locked") return "Locked";
  if (node.status === "learning") return "Learning";
  return "Ready";
}

function ApexConceptNode({ data }: NodeProps<ApexFlowNode>) {
  const { node, tone } = data;
  const style = TONE_STYLE[tone];
  const current = node.is_current || node.status === "current";
  const locked = tone === "locked";

  return (
    <div
      className={`w-[210px] rounded-apex-lg border px-3.5 py-3 transition-shadow ${
        style.card
      } ${current ? "ring-2 ring-apex-secondary ring-offset-2 ring-offset-apex-surface" : ""} ${
        locked ? "opacity-80" : "apex-shadow"
      }`}
    >
      <Handle type="target" position={Position.Top} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" />

      <div className="flex items-center justify-between gap-2">
        <span className={`font-apex-label text-apex-label-sm uppercase tracking-wide ${style.eyebrow}`}>
          {node.chapter ?? "chapter"}
        </span>
        {locked ? (
          <Lock className="h-3.5 w-3.5 text-apex-on-surface-variant" />
        ) : tone === "mastered" ? (
          <Award className="h-3.5 w-3.5 text-apex-primary" />
        ) : (
          <Zap className="h-3.5 w-3.5 text-apex-secondary" />
        )}
      </div>

      <p className="mt-1.5 font-apex-headline text-apex-label-lg leading-snug text-apex-on-surface">
        {node.title}
      </p>

      <div className="mt-2.5 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-apex-full bg-apex-surface-lowest/70">
          <span
            className={`block h-full rounded-apex-full ${style.bar}`}
            style={{ width: `${Math.round(Math.max(node.mastery, 0.02) * 100)}%` }}
          />
        </div>
        <span className="font-apex-mono text-apex-label-sm tabular-nums text-apex-on-surface-variant">
          {Math.round(node.mastery * 100)}%
        </span>
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 rounded-apex-full ${style.dot}`} />
        <span className={`font-apex-label text-apex-label-sm ${style.eyebrow}`}>
          {data.label}
        </span>
      </div>

      <Handle type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" />
    </div>
  );
}

const nodeTypes = { apexConcept: ApexConceptNode };

const LEGEND: Array<{ label: string; tone: ApexTone; hint: string }> = [
  { label: "Mastered", tone: "mastered", hint: "BKT ≥ 0.85" },
  { label: "Active / ready", tone: "active", hint: "unlocked path" },
  { label: "Locked", tone: "locked", hint: "prerequisite missing" },
];

interface KnowledgeGraphModalProps {
  open: boolean;
  onClose: () => void;
  graph: CurriculumGraph | null;
  currentId: string | null | undefined;
  learnerName?: string | null;
  conceptTitle?: string | null;
}

export function KnowledgeGraphModal({
  open,
  onClose,
  graph,
  currentId,
  learnerName,
  conceptTitle,
}: KnowledgeGraphModalProps) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const { nodes, edges } = useMemo(() => {
    if (!graph) return { nodes: [] as ApexFlowNode[], edges: [] as Edge[] };

    const ordered = orderGraphNodes(graph);
    const columns = new Map<number, typeof ordered>();
    for (const node of ordered) {
      const column = columns.get(node.depth) ?? [];
      column.push(node);
      columns.set(node.depth, column);
    }

    const flowNodes: ApexFlowNode[] = [];
    for (const [depth, column] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
      column.forEach((node, index) => {
        const tone = toneOf(node);
        flowNodes.push({
          id: node.id,
          type: "apexConcept",
          position: {
            x: depth * 260,
            y: (index - (column.length - 1) / 2) * 142,
          },
          data: {
            node,
            tone,
            label: toneLabelFor(node, tone),
          },
          draggable: false,
        });
      });
    }

    const flowEdges: Edge[] = graph.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: "smoothstep",
      animated: edge.target === currentId,
      style: { stroke: edge.target === currentId ? "#6d28d9" : "#d6d3d1", strokeWidth: 1.6 },
    }));

    return { nodes: flowNodes, edges: flowEdges };
  }, [graph, currentId]);

  if (!open) return null;

  const mastered = graph
    ? graph.nodes.filter((node) => toneOf(node) === "mastered").length
    : 0;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-apex-on-surface/35 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Knowledge graph"
      onClick={onClose}
    >
      <div
        className="flex h-[88dvh] w-full max-w-6xl flex-col overflow-hidden rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest apex-receipt-shadow"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-apex-outline-variant px-4 py-3.5 sm:px-5">
          <div>
            <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-secondary">
              RT-BKT mastery map
            </p>
            <h2 className="mt-0.5 font-apex-headline text-apex-headline-md text-apex-on-surface">
              {conceptTitle ?? "Knowledge graph"}
            </h2>
            <p className="font-apex-body text-apex-body-md text-apex-on-surface-variant">
              {learnerName ? `${learnerName} · ` : ""}
              {graph?.nodes.length ?? 0} concepts · {mastered} mastered
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-apex-full text-apex-on-surface-variant transition-colors hover:bg-apex-surface-high hover:text-apex-on-surface"
            aria-label="Close knowledge graph"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="apex-dot-canvas min-h-0 flex-1">
          {nodes.length === 0 ? (
            <div className="flex h-full items-center justify-center px-6 text-center font-apex-body text-apex-body-md text-apex-on-surface-variant">
              No curriculum graph is available for this session yet.
            </div>
          ) : (
            <div className="apex-graph h-full w-full">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                fitView
                fitViewOptions={{ padding: 0.16 }}
                minZoom={0.18}
                maxZoom={1.5}
                nodesDraggable={false}
                nodesConnectable={false}
                elementsSelectable={false}
                proOptions={{ hideAttribution: true }}
              >
                <Background color="#d6d3d1" gap={24} size={1.4} />
                <Controls showInteractive={false} position="bottom-left" />
                <MiniMap
                  pannable={false}
                  zoomable={false}
                  nodeColor={(node) =>
                    TONE_STYLE[(node.data as ApexNodeData).tone]?.bar === "bg-apex-primary"
                      ? "#005d42"
                      : TONE_STYLE[(node.data as ApexNodeData).tone]?.bar === "bg-apex-secondary"
                        ? "#6d28d9"
                        : "#a8a29e"
                  }
                  bgColor="#fafaf9"
                  maskColor="rgba(250, 250, 249, 0.7)"
                  position="bottom-right"
                  style={{ width: 138, height: 96 }}
                />
              </ReactFlow>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-apex-outline-variant px-4 py-3 sm:px-5">
          {LEGEND.map((entry) => (
            <span key={entry.label} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-apex-full ${TONE_STYLE[entry.tone].dot}`} />
              <span className="font-apex-label text-apex-label-md text-apex-on-surface">
                {entry.label}
              </span>
              <span className="font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                · {entry.hint}
              </span>
            </span>
          ))}
          <span className="ml-auto font-apex-body text-apex-label-sm text-apex-on-surface-variant">
            Scroll to zoom · drag to pan · Esc to close
          </span>
        </div>
      </div>
    </div>
  );
}
