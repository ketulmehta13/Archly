"use client";

import { ArrowRight, ChevronRight, KeyRound, Link2, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Select } from "@/components/ui/fields";
import {
  addForeignKeyOps,
  dropColumnOps,
  editColumnOps,
  newColumnOp,
  setRelationActionsOps,
} from "@/core/ops/builders";
import type { ColumnPatch } from "@/core/ops/builders";
import { relationCardinality } from "@/core/schema/cardinality";
import { describeType } from "@/core/schema/dialects";
import { REFERENTIAL_ACTIONS } from "@/core/schema/types";
import type { Column, Id, ReferentialAction, Schema, Table } from "@/core/schema/types";
import { runOps, tryRun } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { CommitInput, DefaultEditor, Field, Section, TypeEditor } from "./controls";
import { TableTags } from "./table-tags";

const ACTION_LABEL: Record<ReferentialAction, string> = {
  cascade: "Cascade",
  restrict: "Restrict",
  setNull: "Set null",
  setDefault: "Set default",
  noAction: "No action",
};

function colNames(t: Table, ids: Id[]) {
  return ids.map((id) => t.columns.find((c) => c.id === id)?.name ?? "?").join(", ");
}

function ColumnEditor({
  schema,
  table,
  column,
  expanded,
}: {
  schema: Schema;
  table: Table;
  column: Column;
  expanded: boolean;
}) {
  const select = useWorkspace((s) => s.select);
  const isPk = table.primaryKey.includes(column.id);
  const edit = (patch: ColumnPatch) =>
    tryRun(
      () => editColumnOps(useWorkspace.getState().schema, table.id, column.id, patch),
      `Edit column ${table.name}.${column.name}`,
    );
  const base = `col-${column.id}`;

  return (
    <li className={cn("rounded-md border", expanded ? "border-primary/40 bg-accent/30" : "border-transparent")}>
      <button
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted"
        aria-expanded={expanded}
        onClick={() => select({ kind: "table", id: table.id, ...(expanded ? {} : { columnId: column.id }) })}
      >
        <ChevronRight className={cn("size-3 shrink-0 transition-transform", expanded && "rotate-90")} />
        {isPk && <KeyRound className="size-3 text-amber-500" aria-label="Primary key" />}
        <span className="truncate font-mono font-medium">{column.name}</span>
        <span className="ml-auto truncate font-mono text-muted-foreground">
          {describeType(column.type, schema.enums)}
          {column.nullable ? "?" : ""}
        </span>
      </button>
      {expanded && (
        <div className="space-y-3 px-2 pt-1 pb-3">
          <Field label="Name" htmlFor={`${base}-name`}>
            <CommitInput id={`${base}-name`} className="font-mono" value={column.name} onCommit={(name) => edit({ name })} />
          </Field>
          <Field label="Type" htmlFor={`${base}-type`}>
            <TypeEditor id={`${base}-type`} value={column.type} schema={schema} onChange={(type) => edit({ type })} />
          </Field>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <Checkbox label="Nullable" checked={column.nullable} disabled={isPk} onChange={(e) => edit({ nullable: e.target.checked })} />
            <Checkbox label="Unique" checked={column.unique} onChange={(e) => edit({ unique: e.target.checked })} />
            <Checkbox label="Primary key" checked={isPk} onChange={(e) => edit({ primaryKey: e.target.checked })} />
          </div>
          <Field label="Default" htmlFor={`${base}-default`}>
            <DefaultEditor
              id={`${base}-default`}
              value={column.default}
              type={column.type}
              schema={schema}
              onChange={(d) => edit({ default: d })}
            />
          </Field>
          <Field label="Comment" htmlFor={`${base}-comment`}>
            <CommitInput
              id={`${base}-comment`}
              allowEmpty
              placeholder="What is this column for?"
              value={column.comment ?? ""}
              onCommit={(comment) => edit({ comment })}
            />
          </Field>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={() =>
              tryRun(
                () => dropColumnOps(useWorkspace.getState().schema, table.id, column.id),
                `Drop column ${table.name}.${column.name}`,
              )
            }
          >
            <Trash2 /> Delete column
          </Button>
        </div>
      )}
    </li>
  );
}

function IndexForm({ table, onDone }: { table: Table; onDone: () => void }) {
  const [cols, setCols] = useState<string[]>([]);
  const [unique, setUnique] = useState(false);
  return (
    <div className="mt-2 space-y-2 rounded-md border p-2">
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {table.columns.map((c) => (
          <Checkbox
            key={c.id}
            label={c.name}
            className="font-mono"
            checked={cols.includes(c.name)}
            onChange={(e) => setCols((p) => (e.target.checked ? [...p, c.name] : p.filter((n) => n !== c.name)))}
          />
        ))}
      </div>
      <div className="flex items-center justify-between">
        <Checkbox label="Unique" checked={unique} onChange={(e) => setUnique(e.target.checked)} />
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={cols.length === 0}
            onClick={() => {
              if (runOps([{ op: "addIndex", table: table.name, columns: cols, unique }], `Add index on ${table.name}`)) onDone();
            }}
          >
            Add index
          </Button>
        </div>
      </div>
    </div>
  );
}

export function TableInspector({ table, focusedColumnId }: { table: Table; focusedColumnId?: Id }) {
  const schema = useWorkspace((s) => s.schema);
  const select = useWorkspace((s) => s.select);
  const requestDelete = useUi((s) => s.requestDelete);
  const [addingIndex, setAddingIndex] = useState(false);
  const [refTarget, setRefTarget] = useState("");

  const tableName = (id: Id) => schema.tables.find((t) => t.id === id)?.name ?? "?";
  const outgoing = schema.relations.filter((r) => r.from.tableId === table.id);
  const incoming = schema.relations.filter((r) => r.to.tableId === table.id && r.from.tableId !== table.id);

  const addColumn = () => {
    const op = newColumnOp(useWorkspace.getState().schema, table.id);
    if (!runOps([op], `Add column to ${table.name}`) || op.op !== "addColumn") return;
    const t = useWorkspace.getState().schema.tables.find((x) => x.id === table.id);
    const created = t?.columns.find((c) => c.name === op.column.name);
    if (created) select({ kind: "table", id: table.id, columnId: created.id });
  };

  return (
    <div>
      <div className="border-b px-4 py-3">
        <Field label="Table name" htmlFor="table-name">
          <CommitInput
            id="table-name"
            className="font-mono font-semibold"
            value={table.name}
            onCommit={(to) => runOps([{ op: "renameTable", table: table.name, to }], `Rename table ${table.name}`)}
          />
        </Field>
        <p className="mt-2 text-xs text-muted-foreground">
          Primary key:{" "}
          <span className="font-mono">{table.primaryKey.length ? colNames(table, table.primaryKey) : "none"}</span>
        </p>
      </div>

      <Section
        title={`Columns (${table.columns.length})`}
        action={
          <Button size="sm" variant="ghost" onClick={addColumn}>
            <Plus /> Add
          </Button>
        }
      >
        <ul className="space-y-0.5">
          {table.columns.map((c) => (
            <ColumnEditor key={c.id} schema={schema} table={table} column={c} expanded={focusedColumnId === c.id} />
          ))}
        </ul>
      </Section>

      <Section title="References">
        {outgoing.length === 0 && <p className="text-xs text-muted-foreground">No foreign keys.</p>}
        <ul className="space-y-2">
          {outgoing.map((r) => {
            const target = schema.tables.find((t) => t.id === r.to.tableId)!;
            return (
              <li key={r.id} className="rounded-md border p-2 text-xs">
                <div className="flex items-center gap-1.5 font-mono">
                  <Link2 className="size-3 text-primary" aria-hidden />
                  <span>{colNames(table, r.from.columnIds)}</span>
                  <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                  <button className="text-primary hover:underline" onClick={() => select({ kind: "table", id: target.id })}>
                    {target.name}.{colNames(target, r.to.columnIds)}
                  </button>
                  <span className="ml-auto rounded bg-muted px-1 text-[10px]">{relationCardinality(schema, r)}</span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Drop relation ${r.name}`}
                    onClick={() => runOps([{ op: "dropRelation", name: r.name }], `Drop relation ${r.name}`)}
                  >
                    <X />
                  </Button>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="text-muted-foreground">On delete</span>
                  <Select
                    aria-label={`On delete for ${r.name}`}
                    className="h-7 w-32 text-xs"
                    value={r.onDelete}
                    onChange={(e) =>
                      tryRun(
                        () =>
                          setRelationActionsOps(useWorkspace.getState().schema, r.id, {
                            onDelete: e.target.value as ReferentialAction,
                          }),
                        `Change on delete for ${r.name}`,
                      )
                    }
                  >
                    {REFERENTIAL_ACTIONS.map((a) => (
                      <option key={a} value={a}>
                        {ACTION_LABEL[a]}
                      </option>
                    ))}
                  </Select>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex gap-2">
          <Select aria-label="Table to reference" className="h-7 text-xs" value={refTarget} onChange={(e) => setRefTarget(e.target.value)}>
            <option value="">Reference a table…</option>
            {schema.tables
              .filter((t) => t.primaryKey.length === 1)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </Select>
          <Button
            size="sm"
            variant="outline"
            disabled={!refTarget}
            onClick={() => {
              if (
                tryRun(
                  () => addForeignKeyOps(useWorkspace.getState().schema, table.id, refTarget),
                  `Add reference from ${table.name} to ${tableName(refTarget)}`,
                )
              )
                setRefTarget("");
            }}
          >
            Add
          </Button>
        </div>
        {incoming.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-xs text-muted-foreground">Referenced by</p>
            <ul className="flex flex-wrap gap-1">
              {incoming.map((r) => (
                <li key={r.id}>
                  <button
                    className="rounded border px-1.5 py-0.5 font-mono text-[11px] hover:bg-muted"
                    onClick={() => select({ kind: "table", id: r.from.tableId })}
                  >
                    {tableName(r.from.tableId)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section
        title={`Indexes (${table.indexes.length})`}
        action={
          !addingIndex && (
            <Button size="sm" variant="ghost" onClick={() => setAddingIndex(true)}>
              <Plus /> Add
            </Button>
          )
        }
      >
        {table.indexes.length === 0 && !addingIndex && <p className="text-xs text-muted-foreground">No indexes.</p>}
        <ul className="space-y-1">
          {table.indexes.map((i) => (
            <li key={i.id} className="flex items-center gap-2 font-mono text-xs">
              <span className="truncate">{i.name}</span>
              <span className="truncate text-muted-foreground">({colNames(table, i.columns)})</span>
              {i.unique && <span className="rounded bg-muted px-1 text-[9px] uppercase">unique</span>}
              <Button
                size="icon-sm"
                variant="ghost"
                className="ml-auto"
                aria-label={`Drop index ${i.name}`}
                onClick={() => runOps([{ op: "dropIndex", table: table.name, name: i.name }], `Drop index ${i.name}`)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
        {addingIndex && <IndexForm table={table} onDone={() => setAddingIndex(false)} />}
      </Section>

      <TableTags table={table} />

      <div className="px-4 py-3">
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          onClick={() => requestDelete({ kind: "table", id: table.id })}
        >
          <Trash2 /> Delete table
        </Button>
      </div>
    </div>
  );
}
