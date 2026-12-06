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
import { useMemo } from "react";

import { Lock } from "@/components/icons";
import type { CurriculumGraph, GraphNode, GraphStatus } from "@/lib/types";

type ConceptNodeData = { concept: GraphNode };
type ConceptFlowNode = Node<ConceptNodeData, "concept">;

const STATUS_COLOR: Record<GraphStatus, string> = {
  mastered: "#4fd1b8",
  learning: "#6aa8ff",
  available: "#8f9bb3",
  locked: "#4b5870",
  current: "#f2a33c",
};

function ConceptNode({ data }: NodeProps<ConceptFlowNode>) {
  const concept = data.concept;
  const color = STATUS_COLOR[concept.status];
  const current = concept.is_current || concept.status === "current";
  const locked = concept.status === "locked" && !current;

  return (
    <div
      className={`w-[188px] rounded-xl border px-3.5 py-3 transition ${
        current
          ? "border-saffron/80 bg-[#1b1608] shadow-[0_0_0_1px_rgba(242,163,60,0.35),0_18px_40px_-20px_rgba(242,163,60,0.6)]"
          : locked
            ? "border-line-soft bg-[#0b111d] opacity-60"
            : "border-line bg-panel"
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-1.5 !w-1.5 !border-0 !bg-transparent"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[0.58rem] uppercase tracking-[0.14em] text-muted">
          {concept.chapter ?? "chapter"}
        </span>
        {locked ? (
          <Lock className="h-3 w-3 text-muted" />
        ) : (
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }}
          />
        )}
      </div>
      <p className={`mt-1.5 text-[0.82rem] font-semibold leading-snug ${current ? "text-saffron" : "text-parchment"}`}>
        {concept.title}
      </p>
      <div className="mt-2.5 flex items-center gap-2">
        <div className="meter h-1 flex-1">
          <span
            style={{
              width: `${Math.round(Math.max(concept.mastery, 0.02) * 100)}%`,
              backgroundColor: color,
            }}
          />
        </div>
        <span className="font-mono text-[0.6rem] text-muted">
          {Math.round(concept.mastery * 100)}%
        </span>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-1.5 !w-1.5 !border-0 !bg-transparent"
      />
    </div>
  );
}

const nodeTypes = { concept: ConceptNode };

interface CurriculumGraphProps {
  graph: CurriculumGraph;
  currentId: string;
}

export function CurriculumGraph({ graph, currentId }: CurriculumGraphProps) {
  const { nodes, edges } = useMemo(() => {
    const depths = new Map<string, number>();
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

    const queue = graph.nodes
      .filter((node) => (incoming.get(node.id) ?? 0) === 0)
      .map((node) => node.id);
    for (const id of queue) depths.set(id, 0);

    let guard = 0;
    while (queue.length && guard < graph.nodes.length * 4) {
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
    for (const node of graph.nodes) {
      if (!depths.has(node.id)) depths.set(node.id, 0);
    }

    const columns = new Map<number, GraphNode[]>();
    for (const node of graph.nodes) {
      const depth = depths.get(node.id) ?? 0;
      const column = columns.get(depth) ?? [];
      column.push(node);
      columns.set(depth, column);
    }

    const flowNodes: ConceptFlowNode[] = [];
    for (const [depth, column] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
      column
        .sort((a, b) => a.subject.localeCompare(b.subject) || a.title.localeCompare(b.title))
        .forEach((node, index) => {
          flowNodes.push({
            id: node.id,
            type: "concept",
            position: {
              x: depth * 236,
              y: (index - (column.length - 1) / 2) * 128,
            },
            data: { concept: node },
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
    }));

    return { nodes: flowNodes, edges: flowEdges };
  }, [graph, currentId]);

  if (!graph.nodes.length) {
    return (
      <div className="flex h-full min-h-[280px] items-center justify-center px-6 text-center text-sm text-muted">
        No graph loaded yet.
      </div>
    );
  }

  return (
    <div className="graph-shell h-full min-h-[360px] w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.12 }}
        minZoom={0.2}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#1a2438" gap={22} size={1} />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap
          pannable={false}
          zoomable={false}
          nodeColor={(node) =>
            STATUS_COLOR[(node.data as ConceptNodeData).concept.status] ?? "#4b5870"
          }
          bgColor="#0a0f1b"
          maskColor="rgba(7, 10, 18, 0.82)"
          position="bottom-right"
          style={{ width: 132, height: 94 }}
        />
      </ReactFlow>
    </div>
  );
}
