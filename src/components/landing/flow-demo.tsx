import { ArrowRight, KeyRound, Link2, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { generateMigration } from "@/core/codegen";
import { applyOps } from "@/core/ops/apply";
import { describeOp } from "@/core/ops/describe";
import type { Op } from "@/core/ops/types";
import { describeType } from "@/core/schema/dialects";
import { sequentialIds } from "@/core/schema/ids";
import { emptySchema } from "@/core/schema/types";
import type { Schema, Table } from "@/core/schema/types";
import { cn } from "@/lib/utils";

/**
 * The hero's "sentence → diagram → migration" story, computed at build time
 * with the real engine: the ops, the diagram and the SQL are what DraftDB
 * actually produces for this prompt, not hand-written marketing copy.
 */

const PROMPT = "Add an orders table linked to users, with a status enum";

const BASE: Op[] = [
  {
    op: "addTable",
    name: "users",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "email", type: { kind: "string", length: 255 }, unique: true },
      { name: "created_at", type: { kind: "timestamp", withTimezone: true }, default: { kind: "now" } },
    ],
  },
];

const DRAFT: Op[] = [
  { op: "addEnum", name: "order_status", values: ["pending", "paid", "shipped"] },
  {
    op: "addTable",
    name: "orders",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "user_id", type: { kind: "uuid" } },
      { name: "status", type: { kind: "enum", enum: "order_status" }, default: { kind: "literal", value: "pending" } },
      { name: "total", type: { kind: "decimal", precision: 12, scale: 2 } },
    ],
  },
  { op: "addRelation", from: { table: "orders", columns: ["user_id"] }, to: { table: "users" }, onDelete: "cascade" },
  { op: "addIndex", table: "orders", columns: ["user_id"] },
];

function build(): { before: Schema; after: Schema } {
  const ids = sequentialIds();
  const before = applyOps(emptySchema("postgres"), BASE, { newId: ids });
  if (!before.ok) throw new Error("landing demo: base schema is invalid");
  const after = applyOps(before.schema, DRAFT, { newId: ids });
  if (!after.ok) throw new Error("landing demo: draft is invalid");
  return { before: before.schema, after: after.schema };
}

function MiniTable({ schema, table, added }: { schema: Schema; table: Table; added?: boolean }) {
  const fkCols = new Set(schema.relations.filter((r) => r.from.tableId === table.id).flatMap((r) => r.from.columnIds));
  return (
    <div
      className={cn(
        "relative z-10 w-56 overflow-hidden rounded-lg border bg-card text-[11px] shadow-sm",
        added && "border-[var(--added)] ring-2 ring-[var(--added)]/25",
      )}
    >
      <div className="flex items-center justify-between border-b bg-[var(--node-header)] px-2.5 py-1.5 font-mono font-semibold">
        <span>{table.name}</span>
        {added && <span className="font-sans text-[10px] font-medium text-[var(--added)]">+ new</span>}
      </div>
      {table.columns.map((c) => (
        <div key={c.id} className="flex items-center gap-1.5 px-2.5 py-1 font-mono">
          {table.primaryKey.includes(c.id) ? (
            <KeyRound className="size-3 shrink-0 text-amber-500" aria-label="Primary key" />
          ) : fkCols.has(c.id) ? (
            <Link2 className="size-3 shrink-0 text-primary" aria-label="Foreign key" />
          ) : (
            <span className="size-3 shrink-0" />
          )}
          <span className="shrink-0">{c.name}</span>
          <span className="ml-auto truncate pl-2 text-muted-foreground">{describeType(c.type, schema.enums)}</span>
        </div>
      ))}
    </div>
  );
}

function Panel({ step, title, children }: { step: number; title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col rounded-xl border bg-card/80 p-4 shadow-sm backdrop-blur">
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
          {step}
        </span>
        {title}
      </p>
      <div className="mt-3 flex-1">{children}</div>
    </div>
  );
}

export function FlowDemo() {
  const { before, after } = build();
  const users = after.tables.find((t) => t.name === "users")!;
  const orders = after.tables.find((t) => t.name === "orders")!;
  const sql = generateMigration(before, after).sql.trim();

  return (
    <figure className="grid gap-4 lg:grid-cols-[1fr_1.15fr_1.25fr]" aria-label="Example: from a sentence to a migration">
      <Panel step={1} title="Describe">
        <div className="ml-auto max-w-[95%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2.5 text-sm text-primary-foreground">
          {PROMPT}
        </div>
        <div className="mt-3 rounded-lg border bg-background p-3 text-xs">
          <p className="flex items-center gap-1.5 font-medium">
            <Sparkles className="size-3.5 text-primary" aria-hidden /> Draft ready: {DRAFT.length} changes to review
          </p>
          <ul className="mt-2 space-y-1 font-mono text-[11px] text-muted-foreground">
            {DRAFT.map((op, i) => (
              <li key={i} className="flex gap-1.5">
                <span className="text-[var(--added)]">+</span>
                <span className="min-w-0">{describeOp(op)}</span>
              </li>
            ))}
          </ul>
        </div>
      </Panel>

      <Panel step={2} title="Review the draft">
        <div className="flex h-full flex-col items-center justify-center rounded-lg bg-canvas bg-[radial-gradient(var(--canvas-dot)_1px,transparent_1px)] [background-size:14px_14px] p-4">
          <MiniTable schema={after} table={users} />
          <span aria-hidden className="h-4 border-l-2 border-dashed border-[var(--added)]" />
          <span className="rounded-full border bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            1 : N
          </span>
          <span aria-hidden className="h-4 border-l-2 border-dashed border-[var(--added)]" />
          <MiniTable schema={after} table={orders} added />
        </div>
      </Panel>

      <Panel step={3} title="Ship the migration">
        <pre className="h-full max-h-[26rem] overflow-auto rounded-lg bg-[#0b0d12] p-3 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap text-slate-200">
          <code>{sql}</code>
        </pre>
      </Panel>

      <figcaption className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground lg:col-span-3">
        One sentence <ArrowRight className="size-3" aria-hidden /> {DRAFT.length} validated ops{" "}
        <ArrowRight className="size-3" aria-hidden /> a migration you reviewed. Generated by the real DraftDB engine.
      </figcaption>
    </figure>
  );
}
