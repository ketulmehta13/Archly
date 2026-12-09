"use client";

import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EnumDef } from "@/core/schema/types";
import { runOps } from "@/lib/run-ops";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { CommitInput, Field, Section } from "./controls";

export function EnumInspector({ def }: { def: EnumDef }) {
  const schema = useWorkspace((s) => s.schema);
  const select = useWorkspace((s) => s.select);
  const requestDelete = useUi((s) => s.requestDelete);
  const usedBy = schema.tables.flatMap((t) =>
    t.columns
      .filter((c) => c.type.kind === "enum" && c.type.enumId === def.id)
      .map((c) => ({ tableId: t.id, columnId: c.id, label: `${t.name}.${c.name}` })),
  );

  return (
    <div>
      <div className="border-b px-4 py-3">
        <Field label="Enum name" htmlFor="enum-name">
          <CommitInput
            id="enum-name"
            className="font-mono font-semibold"
            value={def.name}
            onCommit={(renameTo) => runOps([{ op: "changeEnum", enum: def.name, renameTo }], `Rename enum ${def.name}`)}
          />
        </Field>
      </div>
      <Section title={`Values (${def.values.length})`}>
        <ul className="space-y-1">
          {def.values.map((v) => (
            <li key={v} className="flex items-center gap-1">
              <CommitInput
                aria-label={`Rename value ${v}`}
                className="h-7 font-mono text-xs"
                value={v}
                onCommit={(to) =>
                  runOps([{ op: "changeEnum", enum: def.name, renameValues: [{ from: v, to }] }], `Rename ${def.name} value ${v}`)
                }
              />
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove value ${v}`}
                disabled={def.values.length === 1}
                onClick={() => runOps([{ op: "changeEnum", enum: def.name, removeValues: [v] }], `Remove ${def.name} value ${v}`)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="mt-2 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const input = e.currentTarget.elements.namedItem("value") as HTMLInputElement;
            const v = input.value.trim();
            if (v && runOps([{ op: "changeEnum", enum: def.name, addValues: [v] }], `Add ${def.name} value`)) input.value = "";
          }}
        >
          <input
            name="value"
            aria-label="New value"
            placeholder="new_value"
            className="h-7 w-full rounded-md border border-input bg-card px-2 font-mono text-xs"
          />
          <Button size="sm" variant="outline" type="submit">
            <Plus /> Add
          </Button>
        </form>
      </Section>
      <Section title="Used by">
        {usedBy.length === 0 ? (
          <p className="text-xs text-muted-foreground">Not used by any column.</p>
        ) : (
          <ul className="flex flex-wrap gap-1">
            {usedBy.map((u) => (
              <li key={u.columnId}>
                <button
                  className="rounded border px-1.5 py-0.5 font-mono text-[11px] hover:bg-muted"
                  onClick={() => select({ kind: "table", id: u.tableId, columnId: u.columnId })}
                >
                  {u.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <div className="px-4 py-3">
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          onClick={() => requestDelete({ kind: "enum", id: def.id })}
        >
          <Trash2 /> Delete enum
        </Button>
      </div>
    </div>
  );
}
