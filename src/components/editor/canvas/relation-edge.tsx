"use client";

import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath } from "@xyflow/react";
import type { EdgeProps } from "@xyflow/react";
import { memo } from "react";
import type { RelationEdge as RelationEdgeType } from "@/lib/graph";

/**
 * Crow's-foot notation. `source` is the FK (child) side, `target` the
 * referenced (parent) side. Markers use orient="auto-start-reverse", so the
 * same glyph works at either end.
 */
export function EdgeMarkers() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      <defs>
        <marker
          id="dd-one"
          viewBox="0 0 20 20"
          refX="20"
          refY="10"
          markerWidth="20"
          markerHeight="20"
          markerUnits="userSpaceOnUse"
          orient="auto-start-reverse"
        >
          <path className="dd-marker" d="M0 10H20M13 4V16" />
        </marker>
        <marker
          id="dd-many"
          viewBox="0 0 20 20"
          refX="20"
          refY="10"
          markerWidth="20"
          markerHeight="20"
          markerUnits="userSpaceOnUse"
          orient="auto-start-reverse"
        >
          <path className="dd-marker" d="M0 10H20M8 10L20 3M8 10L20 17M6 4V16" />
        </marker>
      </defs>
    </svg>
  );
}

const changeStroke = {
  added: "var(--added)",
  removed: "var(--removed)",
  modified: "var(--modified)",
} as const;

export const RelationEdge = memo(function RelationEdge(props: EdgeProps<RelationEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected } = props;
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 10,
    offset: 24,
  });
  const card = data?.cardinality ?? "1-N";
  const childEnd = card === "1-1" ? "url(#dd-one)" : "url(#dd-many)";
  const parentEnd = card === "N-N" ? "url(#dd-many)" : "url(#dd-one)";
  const stroke = data?.change ? changeStroke[data.change] : selected ? "var(--edge-active)" : undefined;

  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        markerStart={childEnd}
        markerEnd={parentEnd}
        style={{
          strokeWidth: selected ? 2 : 1.5,
          stroke,
          strokeDasharray: card === "N-N" ? "6 4" : undefined,
        }}
      />
      {selected && data && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded-md border bg-card px-2 py-0.5 font-mono text-[10px] text-muted-foreground shadow-sm"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.name} · {card}
            {data.onDelete && data.onDelete !== "noAction" ? ` · on delete ${data.onDelete}` : ""}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
