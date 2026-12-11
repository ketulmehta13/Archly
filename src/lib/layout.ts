import type { ELK as ElkInstance } from "elkjs/lib/elk-api";
import type { Id, Schema } from "@/core/schema/types";
import {
  buildNodes,
  ENUM_WIDTH,
  enumHeight,
  TABLE_WIDTH,
  tableHeight,
} from "./graph";
import type { GraphOptions, Position, Positions } from "./graph";

// elkjs is ~1.5 MB: it loads the first time someone runs auto-layout, not with the editor.
let elk: Promise<ElkInstance> | null = null;
const loadElk = () =>
  (elk ??= import("elkjs/lib/elk.bundled.js").then(({ default: ELK }) => new ELK()).catch((e: unknown) => {
    elk = null; // let a later click retry after a network blip
    throw e;
  }));

/**
 * Auto-layout with elkjs' layered algorithm. Edges run parent → child so
 * referenced tables (users) sit left of the tables that point at them
 * (orders). Enums are laid out as a separate component.
 */
export async function autoLayout(schema: Schema, opts: GraphOptions): Promise<Positions> {
  const visible = new Set(buildNodes(schema, {}, opts).map((n) => n.id));

  const graph = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.spacing.nodeNode": "48",
      "elk.layered.spacing.nodeNodeBetweenLayers": "120",
      "elk.spacing.componentComponent": "80",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      "elk.separateConnectedComponents": "true",
    },
    children: [
      ...schema.tables
        .filter((t) => visible.has(t.id))
        .map((t) => ({ id: t.id, width: TABLE_WIDTH, height: tableHeight(t.columns.length) })),
      ...schema.enums.map((e) => ({ id: e.id, width: ENUM_WIDTH, height: enumHeight(e.values.length) })),
    ],
    edges: schema.relations
      .filter((r) => visible.has(r.from.tableId) && visible.has(r.to.tableId) && r.from.tableId !== r.to.tableId)
      .map((r) => ({ id: r.id, sources: [r.to.tableId], targets: [r.from.tableId] })),
  };

  const result = await (await loadElk()).layout(graph);
  const out: Positions = {};
  for (const c of result.children ?? []) out[c.id] = { x: c.x ?? 0, y: c.y ?? 0 };
  return out;
}

/**
 * Places nodes that have no position yet (e.g. a table just added) in a
 * column to the right of everything else, without moving existing nodes.
 */
export function placeMissing(schema: Schema, positions: Positions, anchor?: Position): Positions {
  const ids: Id[] = [...schema.tables.map((t) => t.id), ...schema.enums.map((e) => e.id)];
  const missing = ids.filter((id) => !positions[id]);
  if (missing.length === 0) return positions;

  const placed = Object.values(positions);
  const maxX = placed.length ? Math.max(...placed.map((p) => p.x)) + TABLE_WIDTH + 80 : 0;
  const minY = placed.length ? Math.min(...placed.map((p) => p.y)) : 0;
  const next = { ...positions };
  const top = anchor?.y ?? minY;
  let x = anchor?.x ?? maxX;
  let y = top;
  for (const id of missing) {
    // Wrap into a new column instead of growing one very tall stack.
    if (y - top > 1400) {
      x += TABLE_WIDTH + 80;
      y = top;
    }
    next[id] = { x, y };
    const t = schema.tables.find((t) => t.id === id);
    y += (t ? tableHeight(t.columns.length) : enumHeight(schema.enums.find((e) => e.id === id)?.values.length ?? 1)) + 40;
  }
  return next;
}
