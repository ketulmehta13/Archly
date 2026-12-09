"use client";

import { ListTree, Table2 } from "lucide-react";
import { Kbd } from "@/components/ui/fields";
import { findManyToMany } from "@/core/schema/cardinality";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import { useWorkspace } from "@/stores/workspace";
import { Section } from "./controls";
import { EnumInspector } from "./enum-inspector";
import { TableInspector } from "./table-inspector";

function Overview() {
  const schema = useWorkspace((s) => s.schema);
  const select = useWorkspace((s) => s.select);
  const nn = findManyToMany(schema).length;
  return (
    <div>
      <div className="border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Schema overview</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {DIALECT_LABEL[schema.dialect]} · {schema.tables.length} tables · {schema.relations.length} relations
          {nn ? ` · ${nn} many-to-many` : ""} · {schema.enums.length} enums
        </p>
      </div>
      <Section title="Tables">
        <ul className="space-y-0.5">
          {schema.tables.map((t) => (
            <li key={t.id}>
              <button
                className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted"
                onClick={() => select({ kind: "table", id: t.id })}
              >
                <Table2 className="size-3.5 text-muted-foreground" aria-hidden />
                <span className="font-mono">{t.name}</span>
                <span className="ml-auto text-muted-foreground">{t.columns.length}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      {schema.enums.length > 0 && (
        <Section title="Enums">
          <ul className="space-y-0.5">
            {schema.enums.map((e) => (
              <li key={e.id}>
                <button
                  className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted"
                  onClick={() => select({ kind: "enum", id: e.id })}
                >
                  <ListTree className="size-3.5 text-enum" aria-hidden />
                  <span className="font-mono">{e.name}</span>
                  <span className="ml-auto text-muted-foreground">{e.values.length}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Tips">
        <ul className="space-y-1.5 text-xs text-muted-foreground">
          <li>Double-click a table or column name on the canvas to rename it.</li>
          <li>Drag from a column&apos;s edge handle onto another column to create a relation.</li>
          <li>
            <Kbd>Ctrl</Kbd> <Kbd>Z</Kbd> undo · <Kbd>Ctrl</Kbd> <Kbd>Shift</Kbd> <Kbd>Z</Kbd> redo ·{" "}
            <Kbd>Del</Kbd> delete selection
          </li>
        </ul>
      </Section>
    </div>
  );
}

export function InspectorPanel() {
  const schema = useWorkspace((s) => s.schema);
  const selection = useWorkspace((s) => s.selection);

  if (selection?.kind === "table") {
    const table = schema.tables.find((t) => t.id === selection.id);
    if (table) return <TableInspector key={table.id} table={table} focusedColumnId={selection.columnId} />;
  }
  if (selection?.kind === "enum") {
    const def = schema.enums.find((e) => e.id === selection.id);
    if (def) return <EnumInspector key={def.id} def={def} />;
  }
  return <Overview />;
}
