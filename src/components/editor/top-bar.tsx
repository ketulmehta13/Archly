"use client";

import { useReactFlow } from "@xyflow/react";
import {
  LayoutDashboard,
  ListPlus,
  Maximize,
  PanelRight,
  Redo2,
  Shuffle,
  Sparkles,
  TableProperties,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Kbd, Select } from "@/components/ui/fields";
import { Tooltip } from "@/components/ui/overlays";
import { newEnumOp, newTableOp } from "@/core/ops/builders";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import { DIALECTS } from "@/core/schema/types";
import type { Dialect } from "@/core/schema/types";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { selectCanRedo, selectCanUndo, useWorkspace } from "@/stores/workspace";
import { AccountArea } from "./account-area";
import { CommitInput } from "./inspector/controls";
import { ExportMenu } from "./io/export-menu";
import { ShareButton } from "./share/share-dialog";

function ToolButton({
  label,
  shortcut,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string;
  shortcut?: string[];
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip
      content={
        <>
          {label}
          {shortcut && (
            <span className="flex gap-0.5">
              {shortcut.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          )}
        </>
      }
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(pressed && "bg-accent text-accent-foreground")}
      >
        {children}
      </Button>
    </Tooltip>
  );
}

export function TopBar() {
  const rf = useReactFlow();
  const projectName = useWorkspace((s) => s.projectName);
  const dialect = useWorkspace((s) => s.schema.dialect);
  const canUndo = useWorkspace(selectCanUndo);
  const canRedo = useWorkspace(selectCanRedo);
  const collapse = useWorkspace((s) => s.collapseJunctions);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const setInspectorOpen = useUi((s) => s.setInspectorOpen);
  const chatOpen = useUi((s) => s.chatOpen);
  const setChatOpen = useUi((s) => s.setChatOpen);
  // Canvas tools only make sense on the database canvas.
  const onCanvas = useUi((s) => s.module === "database");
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
    <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-card px-2">
      <Link href="/" aria-label="Archly home" className="mr-1 rounded-md p-1 hover:bg-muted">
        <LogoMark className="size-6" />
      </Link>
      <ToolButton label="Toggle AI chat" pressed={chatOpen} onClick={() => setChatOpen(!chatOpen)}>
        <Sparkles />
      </ToolButton>
      <CommitInput
        aria-label="Project name"
        className="h-8 w-48 border-transparent bg-transparent font-medium hover:border-input"
        value={projectName}
        onCommit={(name) => ws().setProjectName(name)}
      />
      <Select
        aria-label="SQL dialect"
        className="h-8 w-32 text-xs"
        value={dialect}
        onChange={(e) => {
          const target = e.target.value as Dialect;
          const issues = ws().setDialect(target);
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

      {onCanvas && (
        <>
          <div className="mx-1 h-5 w-px bg-border" aria-hidden />
          <ToolButton label="Add table" onClick={addTable}>
            <TableProperties />
          </ToolButton>
          <ToolButton label="Add enum" onClick={addEnum}>
            <ListPlus />
          </ToolButton>
        </>
      )}
      <div className="mx-1 h-5 w-px bg-border" aria-hidden />
      <ToolButton label="Undo" shortcut={["Ctrl", "Z"]} onClick={() => ws().undo()} disabled={!canUndo}>
        <Undo2 />
      </ToolButton>
      <ToolButton label="Redo" shortcut={["Ctrl", "Shift", "Z"]} onClick={() => ws().redo()} disabled={!canRedo}>
        <Redo2 />
      </ToolButton>
      {onCanvas && (
        <>
          <div className="mx-1 h-5 w-px bg-border" aria-hidden />
          <ToolButton label="Auto-layout" onClick={() => ws().requestLayout()}>
            <LayoutDashboard />
          </ToolButton>
          <ToolButton label="Fit to view" onClick={() => void rf.fitView({ padding: "48px", duration: 300 })}>
            <Maximize />
          </ToolButton>
          <ToolButton
            label="Show many-to-many as direct links"
            pressed={collapse}
            onClick={() => ws().toggleCollapseJunctions()}
          >
            <Shuffle />
          </ToolButton>
        </>
      )}

      <div className="ml-auto flex items-center gap-1">
        <AccountArea />
        <ShareButton />
        <ExportMenu />
        <ToolButton
          label="Toggle inspector"
          pressed={inspectorOpen}
          onClick={() => setInspectorOpen(!inspectorOpen)}
        >
          <PanelRight />
        </ToolButton>
        <ThemeToggle />
      </div>
    </header>
  );
}
