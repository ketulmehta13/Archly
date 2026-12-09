"use client";

import { Handle, Position } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import { KeyRound, Link2, Shuffle } from "lucide-react";
import { memo, useState } from "react";
import type { ChangeKind } from "@/core/ops/changes";
import { handleId, HEADER_HEIGHT, ROW_HEIGHT, TABLE_WIDTH } from "@/lib/graph";
import type { ColumnView, TableNode as TableNodeType } from "@/lib/graph";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/stores/workspace";

const changeRing: Record<ChangeKind, string> = {
  added: "ring-2 ring-added",
  removed: "ring-2 ring-removed opacity-70",
  modified: "ring-2 ring-modified",
};
const changeRow: Record<ChangeKind, string> = {
  added: "bg-added/10",
  removed: "bg-removed/10 line-through",
  modified: "bg-modified/10",
};

/** Inline-editable text: double-click to edit, Enter commits, Escape cancels. */
function InlineName({
  value,
  onCommit,
  className,
  label,
}: {
  value: string;
  onCommit: (next: string) => void;
  className?: string;
  label: string;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing)
    return (
      <span
        className={cn("truncate", className)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
        title="Double-click to rename"
      >
        {value}
      </span>
    );
  return (
    <input
      autoFocus
      aria-label={label}
      defaultValue={value}
      className={cn(
        "nodrag nopan min-w-0 flex-1 rounded border border-ring bg-card px-1 outline-none",
        className,
      )}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = value;
          setEditing(false);
        }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim();
        setEditing(false);
        if (next && next !== value) onCommit(next);
      }}
    />
  );
}

function ColumnRow({
  tableName,
  tableId,
  column,
  focused,
}: {
  tableName: string;
  tableId: string;
  column: ColumnView;
  focused: boolean;
}) {
  const select = useWorkspace((s) => s.select);
  return (
    <div
      className={cn(
        "relative flex items-center gap-2 px-3 text-xs",
        focused && "bg-accent",
        column.change && changeRow[column.change],
      )}
      style={{ height: ROW_HEIGHT }}
      onClick={(e) => {
        // Keep React Flow's node click from replacing the column selection.
        e.stopPropagation();
        select({ kind: "table", id: tableId, columnId: column.id });
      }}
    >
      <Handle id={handleId(column.id, "l")} type="source" position={Position.Left} className="dd-handle" />
      <span className="flex w-4 shrink-0 justify-center text-muted-foreground">
        {column.pk ? (
          <KeyRound className="size-3 text-amber-500" aria-label="Primary key" />
        ) : column.fk ? (
          <Link2 className="size-3 text-primary" aria-label="Foreign key" />
        ) : null}
      </span>
      <InlineName
        label={`Rename column ${column.name}`}
        value={column.name}
        className={cn("font-mono", column.pk && "font-semibold")}
        onCommit={(to) =>
          runOps(
            [{ op: "renameColumn", table: tableName, column: column.name, to }],
            `Rename column ${tableName}.${column.name}`,
          )
        }
      />
      <span className="ml-auto flex shrink-0 items-center gap-1 font-mono text-[11px] text-muted-foreground">
        <span className={cn(column.isEnum && "text-enum")}>{column.typeLabel}</span>
        {column.nullable && <span title="Nullable">?</span>}
        {column.unique && !column.pk && (
          <span className="rounded bg-muted px-1 text-[9px] uppercase" title="Unique">
            uq
          </span>
        )}
      </span>
      <Handle id={handleId(column.id, "r")} type="source" position={Position.Right} className="dd-handle" />
    </div>
  );
}

export const TableNode = memo(function TableNode({ data, selected }: NodeProps<TableNodeType>) {
  const focusedColumn = useWorkspace((s) =>
    s.selection?.kind === "table" && s.selection.id === data.tableId ? s.selection.columnId : undefined,
  );
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border bg-card text-card-foreground shadow-sm transition-shadow",
        selected && "border-primary shadow-md ring-1 ring-primary",
        data.change && changeRing[data.change],
      )}
      style={{ width: TABLE_WIDTH }}
    >
      <div
        className={cn("flex items-center gap-2 border-b bg-node-header px-3", data.isJunction && "bg-muted")}
        style={{ height: HEADER_HEIGHT }}
      >
        {data.isJunction && (
          <Shuffle className="size-3.5 shrink-0 text-muted-foreground" aria-label="Junction table" />
        )}
        <InlineName
          label={`Rename table ${data.name}`}
          value={data.name}
          className="text-sm font-semibold"
          onCommit={(to) => runOps([{ op: "renameTable", table: data.name, to }], `Rename table ${data.name}`)}
        />
        <span className="ml-auto text-[11px] text-muted-foreground">{data.columns.length}</span>
      </div>
      <div className="py-1">
        {data.columns.map((c) => (
          <ColumnRow
            key={c.id}
            tableId={data.tableId}
            tableName={data.name}
            column={c}
            focused={focusedColumn === c.id}
          />
        ))}
      </div>
    </div>
  );
});
