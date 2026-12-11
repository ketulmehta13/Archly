"use client";

import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
} from "@xyflow/react";
import type { Connection, Edge, Node, NodeProps } from "@xyflow/react";
import { useMemo } from "react";
import type { Page } from "@/core/modules/frontend/schema";
import type { Spec } from "@/core/spec/types";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import type { ItemChange } from "./use-preview";

type PageNodeData = { page: Page; roles: string[]; inMenu: boolean; change: ItemChange | null };
type PageNode = Node<PageNodeData, "page">;

const CHANGE_RING: Record<ItemChange, string> = {
  added: "border-added ring-2 ring-added/30",
  modified: "border-modified ring-2 ring-modified/30",
  removed: "border-removed opacity-60",
};

function PageCard({ data }: NodeProps<PageNode>) {
  const { page, roles, inMenu, change } = data;
  return (
    <div className={cn("w-56 rounded-lg border bg-card px-3 py-2 shadow-sm", change && CHANGE_RING[change])}>
      <Handle type="target" position={Position.Left} className="!size-2 !border-0 !bg-muted-foreground/50" />
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{page.name}</p>
        {inMenu && (
          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">Menu</span>
        )}
      </div>
      <p className="truncate font-mono text-xs text-muted-foreground">{page.route}</p>
      <p className="mt-1 truncate text-[11px] text-muted-foreground">{roles.length ? roles.join(", ") : "Public"}</p>
      <Handle type="source" position={Position.Right} className="!size-2 !border-0 !bg-primary" />
    </div>
  );
}

const nodeTypes = { page: PageCard };

/** Columns by route depth ("/" → 0, "/orders" → 1, "/orders/[id]" → 2), rows by route. */
function layout(pages: Page[]): Map<string, { x: number; y: number }> {
  const columns = new Map<number, Page[]>();
  for (const p of [...pages].sort((a, b) => a.route.localeCompare(b.route))) {
    const depth = p.route === "/" ? 0 : p.route.split("/").filter(Boolean).length;
    columns.set(depth, [...(columns.get(depth) ?? []), p]);
  }
  const pos = new Map<string, { x: number; y: number }>();
  for (const [depth, list] of columns) list.forEach((p, i) => pos.set(p.id, { x: depth * 300, y: i * 110 }));
  return pos;
}

/**
 * The sitemap: one card per page, arrows for links between pages. Drag from a
 * page's right handle to another page to add a link; select a link and press
 * Backspace or Delete to remove it.
 */
export function Sitemap({
  spec,
  changeOf,
  readOnly,
}: {
  spec: Spec;
  changeOf: (page: Page) => ItemChange | null;
  readOnly: boolean;
}) {
  const f = spec.frontend;
  const allRoles = spec.requirements.roles;
  const { nodes, edges } = useMemo(() => {
    const roleName = (id: string) => allRoles.find((r) => r.id === id)?.name ?? "?";
    const pos = layout(f.pages);
    const menu = new Set(f.navigation.menu);
    const nodes: PageNode[] = f.pages.map((p) => ({
      id: p.id,
      type: "page",
      position: pos.get(p.id) ?? { x: 0, y: 0 },
      deletable: false,
      data: { page: p, roles: p.roles.map(roleName), inMenu: menu.has(p.id), change: changeOf(p) },
    }));
    const edges: Edge[] = f.navigation.links.map((l) => ({
      id: l.id,
      source: l.from,
      target: l.to,
      label: l.label || undefined,
      deletable: !readOnly,
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      style: { strokeWidth: 1.5 },
    }));
    return { nodes, edges };
  }, [f, allRoles, changeOf, readOnly]);

  const pageName = (id: string) => f.pages.find((p) => p.id === id)?.name ?? id;
  const onConnect = (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    runOps([{ op: "addLink", from: c.source, to: c.target }], `Link ${pageName(c.source)} → ${pageName(c.target)}`);
  };
  const onEdgesDelete = (deleted: Edge[]) => {
    runOps(
      deleted.map((e) => ({ op: "removeLink" as const, from: e.source, to: e.target })),
      deleted.length === 1 ? `Remove link ${pageName(deleted[0]!.source)} → ${pageName(deleted[0]!.target)}` : "Remove links",
    );
  };

  return (
    <ReactFlowProvider>
      <ReactFlow<PageNode, Edge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onConnect={readOnly ? undefined : onConnect}
        onEdgesDelete={readOnly ? undefined : onEdgesDelete}
        nodesConnectable={!readOnly}
        nodesDraggable={false}
        connectionMode={ConnectionMode.Strict}
        deleteKeyCode={readOnly ? null : ["Backspace", "Delete"]}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.2}
        maxZoom={1.5}
        aria-label="Sitemap"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--canvas-dot)" />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </ReactFlowProvider>
  );
}
