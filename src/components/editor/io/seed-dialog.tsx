"use client";

import { Check, Copy, Dices, Download, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { generateSeed, MAX_SEED_ROWS, seedToJson, seedToSql } from "@/core/seed";
import { downloadText, fileSlug } from "@/lib/download";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

type Format = "sql" | "json";
const PREVIEW_LINES = 80;

function SeedBody() {
  const schema = useWorkspace((s) => s.schema);
  const projectName = useWorkspace((s) => s.projectName);
  const [rows, setRows] = useState(10);
  const [seed, setSeed] = useState(42);
  const [format, setFormat] = useState<Format>("sql");
  const [copied, setCopied] = useState(false);

  const result = useMemo(() => generateSeed(schema, { rows, seed }), [schema, rows, seed]);
  const text = useMemo(
    () => (format === "sql" ? seedToSql(schema, result) : seedToJson(result)),
    [format, schema, result],
  );
  const lines = text.split("\n");
  const total = result.tables.reduce((n, t) => n + t.rows.length, 0);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy to the clipboard");
    }
  };

  return (
    <>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Rows per table
          <input
            type="number"
            min={1}
            max={MAX_SEED_ROWS}
            value={rows}
            onChange={(e) => setRows(Math.max(1, Math.min(MAX_SEED_ROWS, Number(e.target.value) || 1)))}
            className="h-8 w-24 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <div className="flex flex-col gap-1 text-xs font-medium">
          Format
          <div role="radiogroup" aria-label="Format" className="flex h-8 rounded-md bg-muted p-0.5">
            {(["sql", "json"] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={format === f}
                onClick={() => setFormat(f)}
                className={cn(
                  "rounded px-3 text-xs transition-colors",
                  format === f ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f === "sql" ? "SQL inserts" : "JSON"}
              </button>
            ))}
          </div>
        </div>
        <Button variant="outline" size="sm" className="h-8" onClick={() => setSeed((s) => s + 1)}>
          <Dices /> Shuffle
        </Button>
        <p className="ml-auto text-xs text-muted-foreground">
          {total.toLocaleString()} rows across {result.tables.length} table{result.tables.length === 1 ? "" : "s"}
        </p>
      </div>

      {result.notes.length > 0 && (
        <ul className="mt-3 list-disc space-y-0.5 rounded-lg border border-modified/40 bg-modified/5 py-2 pr-3 pl-7 text-xs">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      <pre
        aria-label="Seed data preview"
        className="mt-3 min-h-0 flex-1 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed"
      >
        {lines.slice(0, PREVIEW_LINES).join("\n")}
        {lines.length > PREVIEW_LINES && `\n… ${(lines.length - PREVIEW_LINES).toLocaleString()} more lines`}
      </pre>

      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={() => void copy()}>
          {copied ? <Check /> : <Copy />} Copy
        </Button>
        <Button
          onClick={() =>
            downloadText(
              `${fileSlug(projectName)}-seed.${format}`,
              text,
              format === "sql" ? "application/sql" : "application/json",
            )
          }
        >
          <Download /> Download
        </Button>
      </div>
    </>
  );
}

/** Seed data generator: realistic, deterministic rows as SQL inserts or JSON. */
export function SeedDialog() {
  const open = useUi((s) => s.seedOpen);
  const setOpen = useUi((s) => s.setSeedOpen);
  const empty = useWorkspace((s) => s.schema.tables.length === 0);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex h-[min(90dvh,720px)] w-[min(94vw,820px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-card p-5 text-card-foreground shadow-xl">
          <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
            <Dices className="size-4 text-primary" aria-hidden /> Seed data
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            Realistic fake rows that respect your keys, foreign keys, enums and lengths. Parents come first so the
            inserts run top to bottom. Same schema, same rows: shuffle for a different set.
          </Dialog.Description>
          {empty ? (
            <p className="mt-6 text-sm text-muted-foreground">Add some tables first.</p>
          ) : (
            open && <SeedBody />
          )}
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close" className="absolute top-3 right-3">
              <X />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
