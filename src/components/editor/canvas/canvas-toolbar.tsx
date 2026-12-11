"use client";

import { useReactFlow } from "@xyflow/react";
import { LayoutDashboard, ListPlus, Maximize, Settings2, Shuffle, TableProperties } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label, Select } from "@/components/ui/fields";
import { Popover } from "@/components/ui/overlays";
import { newEnumOp, newTableOp } from "@/core/ops/builders";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import { DIALECTS } from "@/core/schema/types";
import type { Dialect } from "@/core/schema/types";
import { runOps } from "@/lib/run-ops";
import { useWorkspace } from "@/stores/workspace";
import { DatabaseMenu } from "../io/export-menu";
import { ToolButton } from "../top-bar";

const Divider = () => <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />;

/** Database settings: the SQL dialect lives here, in its module, not in the top bar. */
function DatabaseSettings() {
  const dialect = useWorkspace((s) => s.schema.dialect);
  const readOnly = useWorkspace((s) => s.role === "viewer");
  return (
    <Popover
      align="start"
      trigger={
        <Button variant="ghost" size="icon" aria-label="Database settings" title="Database settings" className="text-muted-foreground hover:text-foreground">
          <Settings2 />
        </Button>
      }
    >
      <h3 className="text-[13px] font-semibold">Database settings</h3>
      <div className="mt-3 space-y-1">
        <Label htmlFor="db-dialect">SQL dialect</Label>
        <Select
          id="db-dialect"
          className="h-8 w-full"
          disabled={readOnly}
          value={dialect}
          onChange={(e) => {
            const target = e.target.value as Dialect;
            const issues = useWorkspace.getState().setDialect(target);
            if (issues.length)
              toast.error(`Can't switch to ${DIALECT_LABEL[target]} yet`, {
                description: issues
                  .slice(0, 3)
                  .map((i) => i.message)
                  .join("\n"),
              });
          }}
        >
          {DIALECTS.map((d) => (
            <option key={d} value={d}>
              {DIALECT_LABEL[d]}
            </option>
          ))}
        </Select>
        <p className="text-xs text-muted-foreground">Used for generated SQL, migrations and type checks.</p>
      </div>
    </Popover>
  );
}

/** Floating toolbar over the ERD canvas: add, arrange, view and database settings. */
export function CanvasToolbar() {
  const rf = useReactFlow();
  const readOnly = useWorkspace((s) => s.role === "viewer");
  const collapse = useWorkspace((s) => s.collapseJunctions);
  const ws = useWorkspace.getState;

  const addTable = () => {
    const op = newTableOp(ws().schema);
    if (runOps([op], "Add table") && op.op === "addTable") {
      const t = ws().schema.tables.find((x) => x.name === op.name);
      if (t) ws().select({ kind: "table", id: t.id });
    }
  };
  const addEnum = () => {
    const op = newEnumOp(ws().schema);
    if (runOps([op], "Add enum") && op.op === "addEnum") {
      const e = ws().schema.enums.find((x) => x.name === op.name);
      if (e) ws().select({ kind: "enum", id: e.id });
    }
  };

  return (
    <div role="toolbar" aria-label="Canvas tools" className="surface-float absolute top-3 left-3 z-10 flex items-center p-1">
      {!readOnly && (
        <>
          <ToolButton label="Add table" onClick={addTable}>
            <TableProperties />
          </ToolButton>
          <ToolButton label="Add enum" onClick={addEnum}>
            <ListPlus />
          </ToolButton>
          <Divider />
          <ToolButton label="Auto-layout" onClick={() => ws().requestLayout()}>
            <LayoutDashboard />
          </ToolButton>
        </>
      )}
      <ToolButton label="Fit to view" onClick={() => void rf.fitView({ padding: "48px", duration: 300 })}>
        <Maximize />
      </ToolButton>
      <ToolButton label="Show many-to-many as direct links" pressed={collapse} onClick={() => ws().toggleCollapseJunctions()}>
        <Shuffle />
      </ToolButton>
      <Divider />
      <DatabaseSettings />
      <DatabaseMenu />
    </div>
  );
}
