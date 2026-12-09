"use client";

import Editor from "@monaco-editor/react";
import type { BeforeMount } from "@monaco-editor/react";
import { AlertTriangle, Check, Copy, Download } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useIsDark } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/fields";
import { EXPORT_META, exportSchema, generateMigration } from "@/core/codegen";
import { downloadText } from "@/lib/download";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

type View = "sql" | "prisma" | "mongoose" | "migration";

const VIEWS: { id: View; label: string }[] = [
  { id: "sql", label: "SQL" },
  { id: "prisma", label: "Prisma" },
  { id: "mongoose", label: "Mongoose" },
  { id: "migration", label: "Migration" },
];

/** Monaco has no Prisma grammar; a small Monarch tokenizer is enough for read-only code. */
const registerPrisma: BeforeMount = (monaco) => {
  if (monaco.languages.getLanguages().some((l: { id: string }) => l.id === "prisma")) return;
  monaco.languages.register({ id: "prisma" });
  monaco.languages.setMonarchTokensProvider("prisma", {
    keywords: ["model", "enum", "datasource", "generator", "type", "view"],
    typeKeywords: ["String", "Int", "BigInt", "Float", "Decimal", "Boolean", "DateTime", "Json", "Bytes"],
    tokenizer: {
      root: [
        [/\/\/.*$/, "comment"],
        [/"([^"\\]|\\.)*"/, "string"],
        [/@@?[\w.]+/, "annotation"],
        [/\b\d+\b/, "number"],
        [/[A-Za-z_]\w*/, { cases: { "@keywords": "keyword", "@typeKeywords": "type", "@default": "identifier" } }],
      ],
    },
  });
};

export function CodePanel() {
  const schema = useWorkspace((s) => s.schema);
  const versions = useWorkspace((s) => s.versions);
  const migrationFrom = useUi((s) => s.migrationFrom);
  const showMigration = useUi((s) => s.showMigration);
  const dark = useIsDark();
  const [view, setView] = useState<View>(migrationFrom !== null ? "migration" : "sql");
  const [copied, setCopied] = useState(false);

  // Default: the latest version that actually differs from the current schema.
  const fromVersion = useMemo(
    () =>
      versions.find((v) => v.n === migrationFrom) ??
      [...versions].reverse().find((v) => generateMigration(v.schema, schema).statements.length > 0) ??
      versions.at(-1) ??
      null,
    [versions, migrationFrom, schema],
  );

  const { code, language, warnings, filename } = useMemo(() => {
    if (view === "migration") {
      const m = fromVersion ? generateMigration(fromVersion.schema, schema) : null;
      return {
        code: m?.sql ?? "-- No versions yet.\n",
        language: "sql",
        warnings: m?.warnings ?? [],
        filename: `migration_v${fromVersion?.n ?? 0}_to_current.sql`,
      };
    }
    const meta = EXPORT_META[view];
    return { code: exportSchema(schema, view), language: meta.language, warnings: [], filename: meta.filename };
  }, [view, schema, fromVersion]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy to the clipboard");
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <div role="radiogroup" aria-label="Output format" className="flex rounded-md border p-0.5">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={view === v.id}
              onClick={() => setView(v.id)}
              className={cn(
                "rounded px-2 py-1 text-xs font-medium transition-colors",
                view === v.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => void copy()} aria-label="Copy code">
            {copied ? <Check /> : <Copy />}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => downloadText(filename, code)} aria-label={`Download ${filename}`}>
            <Download />
          </Button>
        </div>
      </div>

      {view === "migration" && (
        <div className="shrink-0 space-y-2 border-b px-3 py-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            From
            <Select
              aria-label="Migrate from version"
              className="h-7 flex-1 text-xs"
              value={fromVersion?.n ?? ""}
              onChange={(e) => showMigration(Number(e.target.value))}
            >
              {[...versions].reverse().map((v) => (
                <option key={v.n} value={v.n}>
                  v{v.n} · {v.label}
                </option>
              ))}
            </Select>
            to current
          </label>
          {warnings.length > 0 && (
            <ul className="space-y-1 rounded-md bg-modified/10 p-2 text-[11px] text-modified">
              {warnings.map((w) => (
                <li key={w} className="flex gap-1.5">
                  <AlertTriangle className="mt-px size-3 shrink-0" aria-hidden /> {w}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1">
        <Editor
          value={code}
          language={language}
          theme={dark ? "vs-dark" : "light"}
          beforeMount={registerPrisma}
          loading={<div className="p-4 text-xs text-muted-foreground">Loading editor…</div>}
          options={{
            readOnly: true,
            domReadOnly: true,
            minimap: { enabled: false },
            fontSize: 12,
            lineNumbersMinChars: 3,
            scrollBeyondLastLine: false,
            wordWrap: "on",
            renderLineHighlight: "none",
            automaticLayout: true,
            padding: { top: 8 },
          }}
        />
      </div>
    </div>
  );
}
