"use client";

import { DatabaseZap, FileUp, Loader2, Upload } from "lucide-react";
import { Dialog } from "radix-ui";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label, Select, Textarea } from "@/components/ui/fields";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import { DIALECTS } from "@/core/schema/types";
import type { Dialect, Schema } from "@/core/schema/types";
import { validateSchema } from "@/core/schema/validate";
import { schemaSchema } from "@/core/schema/zod";
import { importSchema } from "@/lib/project-actions";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

type Format = "sql" | "prisma" | "json" | "live";
const MAX_BYTES = 512 * 1024;

const PLACEHOLDER: Record<Exclude<Format, "live">, string> = {
  sql: "CREATE TABLE users (\n  id uuid PRIMARY KEY,\n  email varchar(255) NOT NULL UNIQUE\n);",
  prisma: "model User {\n  id    String @id @default(uuid())\n  email String @unique\n}",
  json: '{ "formatVersion": 1, "dialect": "postgres", "tables": [], "enums": [], "relations": [] }',
};

function detectFormat(filename: string, text: string): Format {
  if (/\.prisma$/i.test(filename) || /^\s*(model|datasource|generator)\s+\w+\s*\{/m.test(text)) return "prisma";
  if (/\.json$/i.test(filename) || /^\s*\{/.test(text)) return "json";
  return "sql";
}

function parseJson(text: string): Schema {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  const parsed = schemaSchema.safeParse(raw);
  if (!parsed.success) throw new Error("This JSON is not a DraftDB schema.");
  const issues = validateSchema(parsed.data);
  if (issues.length) throw new Error(`The schema is inconsistent: ${issues[0]!.message}`);
  return parsed.data;
}

const FORMAT_LABEL: Record<Format, string> = { sql: "SQL", prisma: "Prisma", json: "JSON", live: "PostgreSQL" };

/** Replace the current schema with one parsed from SQL DDL, Prisma or DraftDB JSON. */
export function ImportDialog() {
  const open = useUi((s) => s.importOpen);
  const setOpen = useUi((s) => s.setImportOpen);
  const currentDialect = useWorkspace((s) => s.schema.dialect);
  const [format, setFormat] = useState<Format>("sql");
  const [dialect, setDialect] = useState<Dialect | "auto">("auto");
  const [source, setSource] = useState("");
  const [connection, setConnection] = useState("");
  const [pgSchema, setPgSchema] = useState("public");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadFile = async (file: File) => {
    if (file.size > MAX_BYTES) {
      setError(`That file is larger than ${MAX_BYTES / 1024} KB.`);
      return;
    }
    const text = await file.text();
    setSource(text);
    setFormat(detectFormat(file.name, text));
    setError(null);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      let schema: Schema;
      let warnings: string[] = [];
      if (format === "json") schema = parseJson(source);
      else if (format === "live") {
        const res = await fetch("/api/import/postgres", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ connectionString: connection.trim(), schema: pgSchema.trim() || "public" }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          schema?: Schema;
          warnings?: string[];
          error?: string;
          source?: { rowEstimates?: Record<string, number> };
        };
        if (res.status === 401) throw new Error("Sign in to import from a live database.");
        if (!res.ok || !body.schema) throw new Error(body.error ?? `Import failed (${res.status}).`);
        schema = body.schema;
        warnings = body.warnings ?? [];
        // Planner row estimates make the migration safety check size-aware.
        useUi.getState().setRowEstimates(body.source?.rowEstimates ?? {});
      } else {
        const res = await fetch("/api/import", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ format, source, ...(dialect !== "auto" ? { dialect } : {}) }),
        });
        const body = (await res.json().catch(() => ({}))) as { schema?: Schema; warnings?: string[]; error?: string };
        if (!res.ok || !body.schema) throw new Error(body.error ?? `Import failed (${res.status}).`);
        schema = body.schema;
        warnings = body.warnings ?? [];
      }
      const ok = await importSchema(schema, `Imported ${FORMAT_LABEL[format]} (${schema.tables.length} tables)`);
      if (!ok) return;
      setOpen(false);
      setSource("");
      setConnection("");
      toast.success(`Imported ${schema.tables.length} tables`, {
        description: warnings.length
          ? `${warnings.length} note${warnings.length === 1 ? "" : "s"}: ${warnings.slice(0, 3).join(" · ")}${warnings.length > 3 ? " …" : ""}`
          : "Press Ctrl+Z to undo.",
        duration: warnings.length ? 10_000 : 4000,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && setOpen(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[min(94vw,640px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-card p-5 text-card-foreground shadow-xl"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) void loadFile(f);
          }}
        >
          <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
            <Upload className="size-4" aria-hidden /> Import schema
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            Paste or drop SQL DDL, a Prisma schema or a DraftDB JSON export. It replaces the current schema (Ctrl+Z
            undoes it). Nothing is executed.
          </Dialog.Description>

          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="import-format">Format</Label>
              <Select
                id="import-format"
                className="w-44"
                value={format}
                onChange={(e) => setFormat(e.target.value as Format)}
              >
                <option value="sql">SQL DDL</option>
                <option value="prisma">Prisma</option>
                <option value="json">DraftDB JSON</option>
                <option value="live">Live PostgreSQL</option>
              </Select>
            </div>
            {(format === "sql" || format === "prisma") && (
              <div className="space-y-1">
                <Label htmlFor="import-dialect">Dialect</Label>
                <Select
                  id="import-dialect"
                  className="w-40"
                  value={dialect}
                  onChange={(e) => setDialect(e.target.value as Dialect | "auto")}
                >
                  <option value="auto">Detect</option>
                  {DIALECTS.map((d) => (
                    <option key={d} value={d}>
                      {DIALECT_LABEL[d]}
                      {d === currentDialect ? " (current)" : ""}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {format === "live" && (
              <div className="space-y-1">
                <Label htmlFor="import-pg-schema">Schema</Label>
                <input
                  id="import-pg-schema"
                  className="h-9 w-40 rounded-md border border-input bg-background px-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={pgSchema}
                  maxLength={63}
                  onChange={(e) => setPgSchema(e.target.value)}
                />
              </div>
            )}
            <Button
              variant="outline"
              className={cn("ml-auto", format === "live" && "hidden")}
              onClick={() => fileRef.current?.click()}
            >
              <FileUp /> Choose file
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".sql,.prisma,.json,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadFile(f);
                e.target.value = "";
              }}
            />
          </div>

          {format === "live" ? (
            <div className="mt-3 space-y-2">
              <Label htmlFor="import-connection">Connection string</Label>
              <input
                id="import-connection"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="postgres://readonly_user:password@db.example.com:5432/app"
                className="h-9 w-full rounded-md border border-input bg-background px-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={connection}
                maxLength={2000}
                onChange={(e) => setConnection(e.target.value)}
              />
              <p className="flex gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                <DatabaseZap className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                <span>
                  DraftDB connects once inside a read-only transaction and reads only the system catalog (tables,
                  columns, keys, indexes, enums, comments), never your data. The connection string is used for this
                  request only and is never stored or logged. Use a read-only role; TLS is on unless you add{" "}
                  <code className="font-mono">?sslmode=disable</code>.
                </span>
              </p>
            </div>
          ) : (
            <Textarea
              aria-label="Schema source"
              className="mt-3 min-h-64 flex-1 font-mono text-xs"
              spellCheck={false}
              placeholder={PLACEHOLDER[format]}
              value={source}
              maxLength={MAX_BYTES}
              onChange={(e) => setSource(e.target.value)}
            />
          )}
          {error && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="mt-4 flex items-center justify-end gap-2">
            <span
              className={cn("mr-auto text-xs text-muted-foreground", (!source || format === "live") && "invisible")}
            >
              {(source.length / 1024).toFixed(1)} KB
            </span>
            <Dialog.Close asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </Dialog.Close>
            <Button
              onClick={() => void submit()}
              disabled={busy || !(format === "live" ? connection.trim() : source.trim())}
            >
              {busy && <Loader2 className="animate-spin" />} Replace schema
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
