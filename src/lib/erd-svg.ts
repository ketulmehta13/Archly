import { describeType } from "@/core/schema/dialects";
import type { Id, Schema } from "@/core/schema/types";
import { ENUM_ROW_HEIGHT, ENUM_WIDTH, HEADER_HEIGHT, ROW_HEIGHT, TABLE_WIDTH, enumHeight, tableHeight } from "./graph";
import type { Positions } from "./graph";
import { placeMissing } from "./layout";

/**
 * Pure schema → standalone SVG renderer for "Export diagram". Uses the same
 * node geometry as the canvas so the file matches what you see, but has no
 * DOM dependency (unit-testable, and rasterised to PNG in the browser).
 */

export interface ErdTheme {
  background: string;
  card: string;
  header: string;
  border: string;
  text: string;
  muted: string;
  primary: string;
  edge: string;
  enumAccent: string;
}

export const LIGHT_THEME: ErdTheme = {
  background: "#f6f7fb",
  card: "#ffffff",
  header: "#f8f9fd",
  border: "#e2e8f0",
  text: "#0f172a",
  muted: "#64748b",
  primary: "#4353ff",
  edge: "#8b93a7",
  enumAccent: "#7c3aed",
};

export const DARK_THEME: ErdTheme = {
  background: "#0e1117",
  card: "#12151c",
  header: "#171b24",
  border: "#252a37",
  text: "#e6e8ee",
  muted: "#8b93a7",
  primary: "#6f7cff",
  edge: "#5b6378",
  enumAccent: "#a78bfa",
};

const PAD = 40;
const LOOP = 48;
const FONT = "Inter, ui-sans-serif, system-ui, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function renderErdSvg(
  schema: Schema,
  positions: Positions,
  options: { theme?: ErdTheme; title?: string } = {},
): { svg: string; width: number; height: number } {
  const t = options.theme ?? LIGHT_THEME;
  const pos = placeMissing(schema, positions);
  const boxes = new Map<Id, Box>();
  for (const table of schema.tables) {
    const p = pos[table.id] ?? { x: 0, y: 0 };
    boxes.set(table.id, { x: p.x, y: p.y, width: TABLE_WIDTH, height: tableHeight(table.columns.length) });
  }
  for (const e of schema.enums) {
    const p = pos[e.id] ?? { x: 0, y: 0 };
    boxes.set(e.id, { x: p.x, y: p.y, width: ENUM_WIDTH, height: enumHeight(e.values.length) });
  }

  const all = [...boxes.values()];
  const minX = all.length ? Math.min(...all.map((b) => b.x)) : 0;
  const minY = all.length ? Math.min(...all.map((b) => b.y)) : 0;
  const maxX = all.length ? Math.max(...all.map((b) => b.x + b.width)) : 320;
  const maxY = all.length ? Math.max(...all.map((b) => b.y + b.height)) : 120;
  const titleH = options.title ? 36 : 0;
  // Extra room on the right for relation loops between stacked tables.
  const width = Math.round(maxX - minX + PAD * 2 + LOOP);
  const height = Math.round(maxY - minY + PAD * 2 + titleH);
  const ox = PAD - minX;
  const oy = PAD + titleH - minY;

  const parts: string[] = [];
  parts.push(`<rect width="100%" height="100%" fill="${t.background}"/>`);
  if (options.title)
    parts.push(
      `<text x="${PAD}" y="${PAD + 4}" font-family="${FONT}" font-size="18" font-weight="600" fill="${t.text}">${escapeXml(options.title)}</text>`,
    );

  // Relations first, so tables draw on top of the lines.
  for (const r of schema.relations) {
    const child = schema.tables.find((x) => x.id === r.from.tableId);
    const parent = schema.tables.find((x) => x.id === r.to.tableId);
    const a = boxes.get(r.from.tableId);
    const b = boxes.get(r.to.tableId);
    if (!child || !parent || !a || !b) continue;
    const rowY = (table: typeof child, box: Box, colId: Id | undefined) => {
      const i = Math.max(0, table.columns.findIndex((c) => c.id === colId));
      return box.y + HEADER_HEIGHT + i * ROW_HEIGHT + ROW_HEIGHT / 2 + oy;
    };
    const y1 = rowY(child, a, r.from.columnIds[0]);
    const y2 = rowY(parent, b, r.to.columnIds[0]);
    let x1: number;
    let x2: number;
    let c1: number;
    let c2: number;
    const dx = b.x + b.width / 2 - (a.x + a.width / 2);
    if (a === b || Math.abs(dx) < (a.width + b.width) / 2) {
      // Self-reference or tables stacked in a column: a bracket on the right edge.
      x1 = a.x + a.width + ox;
      x2 = b.x + b.width + ox;
      c1 = Math.max(x1, x2) + LOOP;
      c2 = c1;
    } else if (dx > 0) {
      x1 = a.x + a.width + ox;
      x2 = b.x + ox;
      const d = Math.max(40, (x2 - x1) / 2);
      c1 = x1 + d;
      c2 = x2 - d;
    } else {
      x1 = a.x + ox;
      x2 = b.x + b.width + ox;
      const d = Math.max(40, (x1 - x2) / 2);
      c1 = x1 - d;
      c2 = x2 + d;
    }
    parts.push(
      `<path d="M ${x1} ${y1} C ${c1} ${y1}, ${c2} ${y2}, ${x2} ${y2}" fill="none" stroke="${t.edge}" stroke-width="1.5"/>`,
      `<circle cx="${x1}" cy="${y1}" r="3.5" fill="${t.edge}"/>`,
      `<rect x="${x2 - 1.5}" y="${y2 - 6}" width="3" height="12" fill="${t.edge}"/>`,
    );
  }

  for (const table of schema.tables) {
    const b = boxes.get(table.id)!;
    const x = b.x + ox;
    const y = b.y + oy;
    const fks = new Set(schema.relations.filter((r) => r.from.tableId === table.id).flatMap((r) => r.from.columnIds));
    parts.push(
      `<g data-table-id="${escapeXml(table.id)}">`,
      `<rect x="${x}" y="${y}" width="${b.width}" height="${b.height}" rx="10" fill="${t.card}" stroke="${t.border}"/>`,
      `<path d="M ${x} ${y + HEADER_HEIGHT} V ${y + 10} a 10 10 0 0 1 10 -10 H ${x + b.width - 10} a 10 10 0 0 1 10 10 V ${y + HEADER_HEIGHT} Z" fill="${t.header}" stroke="${t.border}"/>`,
      `<text x="${x + 14}" y="${y + 25}" font-family="${MONO}" font-size="13" font-weight="600" fill="${t.text}">${escapeXml(clip(table.name, 30))}</text>`,
    );
    table.columns.forEach((c, i) => {
      const cy = y + HEADER_HEIGHT + i * ROW_HEIGHT + ROW_HEIGHT / 2 + 4;
      const pk = table.primaryKey.includes(c.id);
      const badge = pk ? "PK" : fks.has(c.id) ? "FK" : "";
      if (badge)
        parts.push(
          `<text x="${x + 12}" y="${cy}" font-family="${FONT}" font-size="9" font-weight="700" fill="${pk ? "#d97706" : t.primary}">${badge}</text>`,
        );
      const type = describeType(c.type, schema.enums) + (c.nullable ? "?" : "");
      parts.push(
        `<text x="${x + 34}" y="${cy}" font-family="${MONO}" font-size="12" fill="${t.text}">${escapeXml(clip(c.name, 20))}</text>`,
        `<text x="${x + b.width - 12}" y="${cy}" text-anchor="end" font-family="${MONO}" font-size="11" fill="${t.muted}">${escapeXml(clip(type, 18))}</text>`,
      );
    });
    parts.push(`</g>`);
  }

  for (const e of schema.enums) {
    const b = boxes.get(e.id)!;
    const x = b.x + ox;
    const y = b.y + oy;
    parts.push(
      `<g>`,
      `<rect x="${x}" y="${y}" width="${b.width}" height="${b.height}" rx="10" fill="${t.card}" stroke="${t.enumAccent}" stroke-opacity="0.5"/>`,
      `<text x="${x + 14}" y="${y + 25}" font-family="${MONO}" font-size="13" font-weight="600" fill="${t.text}">${escapeXml(clip(e.name, 20))}</text>`,
      `<text x="${x + b.width - 12}" y="${y + 25}" text-anchor="end" font-family="${FONT}" font-size="9" font-weight="700" fill="${t.enumAccent}">ENUM</text>`,
    );
    e.values.forEach((v, i) => {
      const vy = y + HEADER_HEIGHT + i * ENUM_ROW_HEIGHT + ENUM_ROW_HEIGHT / 2 + 4;
      parts.push(`<text x="${x + 14}" y="${vy}" font-family="${MONO}" font-size="11" fill="${t.muted}">${escapeXml(clip(v, 24))}</text>`);
    });
    parts.push(`</g>`);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join("")}</svg>`;
  return { svg, width, height };
}

/** Rasterises an SVG string to a PNG blob (browser only). */
export async function svgToPng(svg: string, width: number, height: number, scale = 2): Promise<Blob> {
  const img = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Couldn't render the diagram."));
  });
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await loaded;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't render the diagram.");
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't render the diagram."))), "image/png"),
  );
}
