"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  NodeChangeset,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";
import type { Connection, EdgeTypes, IsValidConnection, NodeTypes } from "@xyflow/react";
import { LayoutTemplate, Table2 } from "lucide-react";
import { Kbd } from "@/components/ui/fields";
import { CanvasToolbar } from "./canvas-toolbar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { connectColumnsOps, newTableOp } from "@/core/ops/builders";
import { buildEdges, buildNodes, columnIdFromHandle } from "@/lib/graph";
import type { SchemaNode } from "@/lib/graph";
import { autoLayout, placeMissing } from "@/lib/layout";
import { annotateEdges, annotateNodes, previewOps } from "@/lib/review";
import { runOps, tryRun } from "@/lib/run-ops";
import { selectedOps, useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { Button } from "@/components/ui/button";
import { ReviewBar } from "../review/review-bar";
import { EnumNode } from "./enum-node";
import { EdgeMarkers, RelationEdge } from "./relation-edge";
import { TableNode } from "./table-node";

const nodeTypes: NodeTypes = { table: TableNode, enum: EnumNode };
const edgeTypes: EdgeTypes = { relation: RelationEdge };

export function SchemaCanvas() {
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  const positions = useWorkspace((s) => s.positions);
  const collapseJunctions = useWorkspace((s) => s.collapseJunctions);
  const layoutRequest = useWorkspace((s) => s.layoutRequest);
  const selection = useWorkspace((s) => s.selection);
  const setPositions = useWorkspace((s) => s.setPositions);
  const select = useWorkspace((s) => s.select);
  const rf = useReactFlow();

  // Draft review: preview the reviewed draft on top of the live schema.
  const reviewing = useChat((s) => s.reviewing);
  const excluded = useChat((s) => s.excluded);
  const reviewDraft = useChat((s) => s.messages.find((m) => m.id === s.reviewing)?.draft);
  const preview = useMemo(
    () => (reviewing && reviewDraft ? previewOps(schema, selectedOps(reviewDraft, excluded), extras) : null),
    [reviewing, reviewDraft, excluded, schema, extras],
  );
  const review = preview?.ok ? preview : null;
  const displaySchema = review ? review.merged : schema;
  const displayPositions = useMemo(
    () => (review ? placeMissing(review.merged, positions) : positions),
    [review, positions],
  );

  const opts = useMemo(() => ({ collapseJunctions }), [collapseJunctions]);
  const [nodes, setNodes] = useState<SchemaNode[]>([]);
  const [connecting, setConnecting] = useState(false);

  // Derive nodes from the schema; the store's selection is the source of truth.
  useEffect(() => {
    const built = buildNodes(displaySchema, displayPositions, opts);
    const annotated = review ? annotateNodes(built, review.changes) : built;
    setNodes(annotated.map((n) => ({ ...n, selected: selection?.id === n.id })));
  }, [displaySchema, displayPositions, opts, selection, review]);

  // Fit only once the laid-out positions have reached React Flow's nodes.
  const pendingFit = useRef(false);
  // Bring the whole draft into view when a review starts.
  useEffect(() => {
    if (reviewing) pendingFit.current = true;
  }, [reviewing]);
  useEffect(() => {
    if (!pendingFit.current || nodes.length === 0) return;
    pendingFit.current = false;
    const id = requestAnimationFrame(() => void rf.fitView({ padding: "48px", duration: 300 }));
    return () => cancelAnimationFrame(id);
  }, [nodes, rf]);

  // Layout: full auto-layout when nothing is placed yet or on request,
  // otherwise only place nodes that are new (e.g. a table just added).
  // Starts at the current request so a remount (e.g. hot reload) never re-runs layout.
  const lastLayout = useRef(layoutRequest);
  useEffect(() => {
    const hasAny = schema.tables.length + schema.enums.length > 0;
    if (!hasAny) return;
    const needFull = Object.keys(positions).length === 0 || lastLayout.current !== layoutRequest;
    if (needFull) {
      lastLayout.current = layoutRequest;
      let cancelled = false;
      void autoLayout(schema, opts)
        // If the layout engine can't load (offline), fall back to simple columns rather than an empty canvas.
        .catch(() => placeMissing(schema, {}))
        .then((p) => {
          if (cancelled) return;
          pendingFit.current = true;
          setPositions(p);
        });
      return () => {
        cancelled = true;
      };
    }
    const placed = placeMissing(schema, positions);
    if (placed !== positions) setPositions(placed);
  }, [schema, positions, opts, layoutRequest, setPositions, rf]);

  const edges = useMemo(() => {
    const boxes = new Map(nodes.map((n) => [n.id, { x: n.position.x, width: n.width ?? 0 }]));
    const built = buildEdges(displaySchema, boxes, opts);
    return review ? annotateEdges(built, review.changes) : built;
  }, [nodes, displaySchema, opts, review]);

  const onNodesChange = useCallback((changes: NodeChangeset<SchemaNode>) => {
    // Selection is driven by clicks → store, and deletes by our own confirm
    // flow, so React Flow's own select/remove changes are dropped.
    const kept = new NodeChangeset<SchemaNode>(
      changes.toArray().filter((c) => c.type !== "select" && c.type !== "remove"),
    );
    if (!kept.isEmpty()) setNodes((ns) => kept.applyTo(ns));
  }, []);

  const onNodeDragStop = useCallback(
    (_: unknown, __: unknown, dragged: SchemaNode[]) => {
      const next = { ...useWorkspace.getState().positions };
      for (const n of dragged) next[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
      setPositions(next);
    },
    [setPositions],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const a = columnIdFromHandle(c.sourceHandle);
      const b = columnIdFromHandle(c.targetHandle);
      if (!a || !b || !c.source || !c.target) return;
      tryRun(
        () =>
          connectColumnsOps(useWorkspace.getState().schema, { tableId: c.source, columnId: a }, { tableId: c.target, columnId: b }),
        "Add relation",
      );
    },
    [],
  );

  const isValidConnection: IsValidConnection = useCallback((c) => {
    const a = columnIdFromHandle(c.sourceHandle);
    const b = columnIdFromHandle(c.targetHandle);
    return Boolean(a && b && a !== b);
  }, []);

  // What's on the canvas, previewed draft included: no empty state over draft tables.
  const empty = displaySchema.tables.length === 0 && displaySchema.enums.length === 0;

  return (
    <div className="relative h-full w-full">
      <EdgeMarkers />
      <CanvasToolbar />
      {reviewing && reviewDraft && preview && (
        <ReviewBar
          messageId={reviewing}
          preview={preview}
          selected={reviewDraft.ops.length - excluded.length}
          total={reviewDraft.ops.length}
        />
      )}
      <ReactFlow<SchemaNode>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={onNodeDragStop}
        onNodeClick={(_, n) => {
          select(n.type === "enum" ? { kind: "enum", id: n.id } : { kind: "table", id: n.id });
          // The inspector starts collapsed: selecting something to edit opens it.
          useUi.getState().setRightTab("inspect");
        }}
        onPaneClick={() => select(null)}
        onConnect={onConnect}
        onConnectStart={() => setConnecting(true)}
        onConnectEnd={() => setConnecting(false)}
        isValidConnection={isValidConnection}
        connectionMode={ConnectionMode.Loose}
        nodesDraggable={!review}
        nodesConnectable={!review}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        minZoom={0.15}
        maxZoom={2}
        fitView
        fitViewOptions={{ padding: "48px" }}
        className={connecting ? "dd-connecting" : undefined}
        aria-label="Schema diagram"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--canvas-dot)" />
        <Controls showInteractive={false} position="bottom-left" className="!overflow-hidden !rounded-lg !border !shadow-surface" />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          nodeClassName={(n) => (n.type === "enum" ? "dd-mini-enum" : "dd-mini-table")}
          className="!overflow-hidden !rounded-lg !border !shadow-surface max-md:!hidden"
          ariaLabel="Diagram overview"
        />
      </ReactFlow>

      {empty && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
          <div className="pointer-events-auto flex max-w-md flex-col items-center text-center">
            {/* A faded preview of a filled diagram. */}
            <div aria-hidden className="relative mb-6 h-28 w-80 select-none">
              {[
                ["left-0 top-2", "w-28"],
                ["right-0 top-0", "w-24"],
                ["left-28 top-16", "w-28"],
              ].map(([pos, w]) => (
                <div key={pos} className={`absolute ${pos} ${w} overflow-hidden rounded-lg border bg-card/70 opacity-70 shadow-surface`}>
                  <div className="h-5 border-b bg-node-header" />
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="mx-2 my-1.5 h-1.5 rounded-full bg-foreground/10" />
                  ))}
                </div>
              ))}
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="rounded-xl border bg-card p-2.5 text-primary shadow-float">
                  <Table2 className="size-5" />
                </div>
              </div>
            </div>
            <p className="text-[15px] font-medium">Design your database</p>
            <p className="mt-1 text-[13px] text-muted-foreground">Start from a template, or add your first table.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button onClick={() => useUi.getState().openTemplates()}>
                <LayoutTemplate /> Browse templates
              </Button>
              <Button
                variant="outline"
                onClick={() => runOps([newTableOp(useWorkspace.getState().schema, "users")], "Add table")}
              >
                Add manually
              </Button>
            </div>
            <p className="mt-3 flex items-center gap-1 text-xs text-muted-foreground">
              or press <Kbd>Ctrl</Kbd>
              <Kbd>K</Kbd> to ask AI
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
