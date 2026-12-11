"use client";

import Editor from "@monaco-editor/react";
import { Check, Copy, Download } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useIsDark } from "@/components/theme";
import { Button } from "@/components/ui/button";
import type { ModuleId } from "@/core/modules/common";
import { openApiJson, openApiYaml } from "@/core/modules/backend/openapi";
import { navigationModule, routeTree } from "@/core/modules/frontend/codegen";
import { cssVariables, designTokensJson, shadcnTheme, tailwindTheme } from "@/core/modules/design/codegen";
import { joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { downloadText } from "@/lib/download";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

export interface CodeView {
  id: string;
  label: string;
  language: string;
  filename: string;
  code: (spec: Spec) => string;
}

/** Generated files per module (the database has its own CodePanel). */
export const MODULE_CODE: Partial<Record<ModuleId, CodeView[]>> = {
  backend: [
    { id: "openapi-yaml", label: "OpenAPI YAML", language: "yaml", filename: "openapi.yaml", code: openApiYaml },
    { id: "openapi-json", label: "OpenAPI JSON", language: "json", filename: "openapi.json", code: openApiJson },
  ],
  frontend: [
    { id: "routes", label: "Routes", language: "plaintext", filename: "routes.txt", code: routeTree },
    { id: "navigation", label: "navigation.ts", language: "typescript", filename: "navigation.ts", code: navigationModule },
  ],
  design: [
    { id: "tailwind", label: "Tailwind v4", language: "css", filename: "theme.css", code: (s) => tailwindTheme(s.design) },
    { id: "css", label: "CSS variables", language: "css", filename: "variables.css", code: (s) => cssVariables(s.design) },
    { id: "shadcn", label: "shadcn/ui", language: "css", filename: "globals.css", code: (s) => shadcnTheme(s.design) },
    { id: "tokens", label: "Tokens JSON", language: "json", filename: "tokens.json", code: (s) => designTokensJson(s.design) },
  ],
};

export const hasModuleCode = (m: ModuleId) => !!MODULE_CODE[m]?.length;

/** Read-only viewer for a module's generated files, styled like the database Code tab. */
export function ModuleCodePanel() {
  const module = useUi((s) => s.module);
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  const dark = useIsDark();
  const views = MODULE_CODE[module] ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const view = views.find((v) => v.id === chosen) ?? views[0];
  const code = useMemo(() => (view ? view.code(joinSpec(schema, extras)) : ""), [view, schema, extras]);
  if (!view) return null;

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
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={view.id === v.id}
              onClick={() => setChosen(v.id)}
              className={cn(
                "rounded px-2 py-1 text-xs font-medium transition-colors",
                view.id === v.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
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
          <Button size="sm" variant="ghost" onClick={() => downloadText(view.filename, code)} aria-label={`Download ${view.filename}`}>
            <Download />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <Editor
          value={code}
          language={view.language}
          theme={dark ? "vs-dark" : "light"}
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
