import type { Edge, Node } from "@xyflow/react";
import type { ChangeKind } from "@/core/ops/changes";
import { findManyToMany, relationCardinality } from "@/core/schema/cardinality";
import { describeType } from "@/core/schema/dialects";
import type { Cardinality, Id, ReferentialAction, Schema } from "@/core/schema/types";

/**
 * Pure schema → React Flow graph mapping. Kept free of React so it can be
 * unit-tested and reused by the draft-review overlay.
 */

export const TABLE_WIDTH = 272;
export const HEADER_HEIGHT = 40;
export const ROW_HEIGHT = 28;
export const NODE_PADDING = 8;
export const ENUM_WIDTH = 200;
export const ENUM_ROW_HEIGHT = 24;

export const tableHeight = (columns: number) => HEADER_HEIGHT + columns * ROW_HEIGHT + NODE_PADDING;
export const enumHeight = (values: number) => HEADER_HEIGHT + values * ENUM_ROW_HEIGHT + NODE_PADDING;

export interface Position {
  x: number;
  y: number;
}
export type Positions = Record<Id, Position>;

export interface ColumnView {
  id: Id;
  name: string;
  typeLabel: string;
  isEnum: boolean;
  pk: boolean;
  fk: boolean;
  unique: boolean;
  nullable: boolean;
  hasDefault: boolean;
  change?: ChangeKind;
}

export type TableNodeData = {
  tableId: Id;
  name: string;
  comment?: string;
  columns: ColumnView[];
  isJunction: boolean;
  change?: ChangeKind;
};

export type EnumNodeData = {
  enumId: Id;
  name: string;
  values: string[];
  usedBy: number;
  change?: ChangeKind;
};

export type RelationEdgeData = {
  relationId?: Id;
  name: string;
  cardinality: Cardinality;
  onDelete?: ReferentialAction;
  change?: ChangeKind;
};

export type TableNode = Node<TableNodeData, "table">;
export type EnumNode = Node<EnumNodeData, "enum">;
export type SchemaNode = TableNode | EnumNode;
export type RelationEdge = Edge<RelationEdgeData, "relation">;

export interface GraphOptions {
  collapseJunctions: boolean;
}

export const handleId = (columnId: Id, side: "l" | "r") => `${columnId}:${side}`;
export const columnIdFromHandle = (handle: string | null | undefined) =>
  handle ? (handle.split(":")[0] ?? null) : null;

function hiddenJunctions(schema: Schema, opts: GraphOptions): Set<Id> {
  return opts.collapseJunctions
    ? new Set(findManyToMany(schema).map((m) => m.junctionTableId))
    : new Set();
}

export function buildNodes(schema: Schema, positions: Positions, opts: GraphOptions): SchemaNode[] {
  const junctions = new Set(findManyToMany(schema).map((m) => m.junctionTableId));
  const hidden = opts.collapseJunctions ? junctions : new Set<Id>();
  const fkCols = new Set(schema.relations.flatMap((r) => r.from.columnIds));

  const tables: TableNode[] = schema.tables
    .filter((t) => !hidden.has(t.id))
    .map((t) => ({
      id: t.id,
      type: "table",
      ariaLabel: `Table ${t.name}, ${t.columns.length} columns`,
      position: positions[t.id] ?? { x: 0, y: 0 },
      width: TABLE_WIDTH,
      height: tableHeight(t.columns.length),
      data: {
        tableId: t.id,
        name: t.name,
        ...(t.comment ? { comment: t.comment } : {}),
        isJunction: junctions.has(t.id),
        columns: t.columns.map((c) => ({
          id: c.id,
          name: c.name,
          typeLabel: describeType(c.type, schema.enums),
          isEnum: c.type.kind === "enum",
          pk: t.primaryKey.includes(c.id),
          fk: fkCols.has(c.id),
          unique: c.unique,
          nullable: c.nullable,
          hasDefault: c.default !== undefined,
        })),
      },
    }));

  const enums: EnumNode[] = schema.enums.map((e) => ({
    id: e.id,
    type: "enum",
    ariaLabel: `Enum ${e.name}, ${e.values.length} values`,
    position: positions[e.id] ?? { x: 0, y: 0 },
    width: ENUM_WIDTH,
    height: enumHeight(e.values.length),
    data: {
      enumId: e.id,
      name: e.name,
      values: e.values,
      usedBy: schema.tables.reduce(
        (n, t) =>
          n + t.columns.filter((c) => c.type.kind === "enum" && c.type.enumId === e.id).length,
        0,
      ),
    },
  }));

  return [...tables, ...enums];
}

/** Picks left/right handles so edges leave each node on the side facing the other. */
function sides(
  boxes: Map<Id, { x: number; width: number }>,
  from: Id,
  to: Id,
): ["l" | "r", "l" | "r"] {
  if (from === to) return ["r", "r"];
  const a = boxes.get(from);
  const b = boxes.get(to);
  if (!a || !b) return ["r", "l"];
  return a.x + a.width / 2 <= b.x + b.width / 2 ? ["r", "l"] : ["l", "r"];
}

export function buildEdges(
  schema: Schema,
  boxes: Map<Id, { x: number; width: number }>,
  opts: GraphOptions,
): RelationEdge[] {
  const hidden = hiddenJunctions(schema, opts);
  const edges: RelationEdge[] = [];

  for (const r of schema.relations) {
    if (hidden.has(r.from.tableId)) continue;
    const [sSide, tSide] = sides(boxes, r.from.tableId, r.to.tableId);
    edges.push({
      id: r.id,
      type: "relation",
      source: r.from.tableId,
      target: r.to.tableId,
      sourceHandle: handleId(r.from.columnIds[0]!, sSide),
      targetHandle: handleId(r.to.columnIds[0]!, tSide),
      data: {
        relationId: r.id,
        name: r.name,
        cardinality: relationCardinality(schema, r),
        onDelete: r.onDelete,
      },
    });
  }

  if (opts.collapseJunctions) {
    for (const m of findManyToMany(schema)) {
      const [aId, bId] = m.tableIds;
      const a = schema.tables.find((t) => t.id === aId);
      const b = schema.tables.find((t) => t.id === bId);
      const junction = schema.tables.find((t) => t.id === m.junctionTableId);
      if (!a?.primaryKey[0] || !b?.primaryKey[0] || !junction) continue;
      const [sSide, tSide] = sides(boxes, a.id, b.id);
      edges.push({
        id: `nn:${m.junctionTableId}`,
        type: "relation",
        source: a.id,
        target: b.id,
        sourceHandle: handleId(a.primaryKey[0], sSide),
        targetHandle: handleId(b.primaryKey[0], tSide),
        data: { name: `via ${junction.name}`, cardinality: "N-N" },
      });
    }
  }
  return edges;
}
