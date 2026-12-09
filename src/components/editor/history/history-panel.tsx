"use client";

import { FileCode2, Flag, History, RotateCcw, Save, Sparkles, Upload, UserRound } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { summarizeDiff } from "@/core/ops/changes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/fields";
import { cn } from "@/lib/utils";
import { restoreVersion, saveVersion } from "@/lib/project-actions";
import { timeAgo } from "@/lib/versions";
import { useUi } from "@/stores/ui";
import type { Version, VersionSource } from "@/lib/versions";
import { selectHasUnsavedChanges, useWorkspace } from "@/stores/workspace";

const sourceIcon: Record<VersionSource, typeof Flag> = {
  initial: Flag,
  ai: Sparkles,
  manual: UserRound,
  restore: RotateCcw,
  import: Upload,
};

function VersionRow({ v, prev, current }: { v: Version; prev?: Version; current: boolean }) {
  const showMigration = useUi((s) => s.showMigration);
  const parts = useMemo(
    () => (prev ? summarizeDiff(prev.schema, v.schema).parts : []),
    [prev, v.schema],
  );
  const Icon = sourceIcon[v.source];

  return (
    <li className={cn("group rounded-lg border px-3 py-2", current ? "border-primary/40 bg-primary/5" : "bg-background")}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium" title={v.label}>
            <span className="text-muted-foreground">v{v.n}</span> {v.label}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {timeAgo(v.createdAt)}
            {current && <span className="ml-1.5 font-medium text-primary">· current</span>}
          </p>
          {parts.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-1 font-mono text-[10px]">
              {parts.map((p) => (
                <span
                  key={p}
                  className={cn(
                    "rounded px-1 py-px",
                    p.startsWith("+") && "bg-added/15 text-added",
                    p.startsWith("−") && "bg-removed/15 text-removed",
                    p.startsWith("~") && "bg-modified/15 text-modified",
                  )}
                >
                  {p}
                </span>
              ))}
            </p>
          )}
        </div>
        {!current && (
          <div className="flex shrink-0 flex-col items-end gap-0.5 opacity-70 group-hover:opacity-100">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void restoreVersion(v.n).then(
                  (ok) => ok && toast.success(`Restored v${v.n}`, { description: "Press Ctrl+Z to undo." }),
                );
              }}
            >
              <RotateCcw /> Restore
            </Button>
            <Button size="sm" variant="ghost" title={`Migration SQL from v${v.n} to the current schema`} onClick={() => showMigration(v.n)}>
              <FileCode2 /> Migration
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

export function HistoryPanel() {
  const versions = useWorkspace((s) => s.versions);
  const schema = useWorkspace((s) => s.schema);
  const unsaved = useWorkspace(selectHasUnsavedChanges);
  const [label, setLabel] = useState("");

  const save = () => {
    void saveVersion(label || "Manual checkpoint").then((ok) => {
      if (!ok) return;
      setLabel("");
      toast.success("Version saved");
    });
  };

  return (
    <div>
      <div className="border-b px-4 py-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <History className="size-4" aria-hidden /> Versions
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Applying an AI draft saves a version automatically. Restoring is undoable.
        </p>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (unsaved) save();
          }}
        >
          <Input
            aria-label="Version name"
            placeholder={unsaved ? "Name this version (optional)" : "No unsaved changes"}
            value={label}
            maxLength={120}
            disabled={!unsaved}
            onChange={(e) => setLabel(e.target.value)}
            className="h-8 text-xs"
          />
          <Button type="submit" size="sm" disabled={!unsaved} className="h-8">
            <Save /> Save
          </Button>
        </form>
      </div>
      <ol className="space-y-2 p-3">
        {[...versions].reverse().map((v) => {
          const idx = versions.indexOf(v);
          return <VersionRow key={v.n} v={v} prev={versions[idx - 1]} current={v.schema === schema} />;
        })}
      </ol>
    </div>
  );
}
