"use client";

import { Check, LayoutTemplate, Loader2 } from "lucide-react";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { toast } from "sonner";
import { TemplateIcon } from "@/components/templates/template-icon";
import { Button } from "@/components/ui/button";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import { buildTemplate, TEMPLATES, templateStats } from "@/core/templates";
import { importSchema } from "@/lib/project-actions";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

const UNTITLED = "Untitled schema";

/** Applies a template to the open schema (one undoable step, saved as a version). */
export async function applyTemplate(id: string): Promise<boolean> {
  const meta = TEMPLATES.find((t) => t.id === id);
  if (!meta) return false;
  const schema = buildTemplate(id, useWorkspace.getState().schema.dialect);
  const ok = await importSchema(schema, `Template: ${meta.name}`);
  if (!ok) return false;
  if (useWorkspace.getState().projectName === UNTITLED) useWorkspace.getState().setProjectName(meta.name);
  toast.success(`Started from the ${meta.name} template`, {
    description: `${schema.tables.length} tables · press Ctrl+Z to undo.`,
  });
  return true;
}

/** Gallery of starter schemas. Replaces the current schema (undoable). */
export function TemplatesDialog() {
  const open = useUi((s) => s.templatesOpen);
  const pick = useUi((s) => s.templatePick);
  const close = useUi((s) => s.closeTemplates);
  const dialect = useWorkspace((s) => s.schema.dialect);
  const current = useWorkspace((s) => s.schema.tables.length);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = TEMPLATES.find((t) => t.id === (selectedId ?? pick)) ?? TEMPLATES[0]!;
  const stats = templateStats(selected.id);

  const dismiss = () => {
    close();
    setSelectedId(null);
  };

  const apply = async () => {
    setBusy(true);
    const ok = await applyTemplate(selected.id);
    setBusy(false);
    if (ok) dismiss();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && !busy && dismiss()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[min(94vw,820px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-card p-5 text-card-foreground shadow-xl">
          <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
            <LayoutTemplate className="size-4" aria-hidden /> Start from a template
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            Production-shaped starting points, built for {DIALECT_LABEL[dialect]}. Adapt them by hand or ask the AI.
          </Dialog.Description>

          <div className="mt-4 grid min-h-0 flex-1 gap-4 overflow-hidden sm:grid-cols-[240px_1fr]">
            <div className="flex flex-col gap-1 overflow-y-auto" role="listbox" aria-label="Templates">
              {TEMPLATES.map((t) => {
                const active = t.id === selected.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => setSelectedId(t.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors",
                      active ? "border-primary bg-primary/5" : "border-transparent hover:bg-muted",
                    )}
                  >
                    <TemplateIcon
                      id={t.id}
                      className={cn("size-5 shrink-0", active ? "text-primary" : "text-muted-foreground")}
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">{t.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {templateStats(t.id).tables.length} tables
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <section className="min-h-0 overflow-y-auto rounded-lg border bg-background/50 p-4" aria-live="polite">
              <h3 className="flex items-center gap-2 font-semibold">
                <TemplateIcon id={selected.id} className="size-4 text-primary" /> {selected.name}
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">{selected.summary}</p>
              <p className="mt-3 text-xs text-muted-foreground">
                {stats.tables.length} tables · {stats.relations} relations · {stats.enums} enum{stats.enums === 1 ? "" : "s"}
              </p>
              <ul className="mt-3 space-y-1.5 text-sm">
                {selected.highlights.map((h) => (
                  <li key={h} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {stats.tables.map((name) => (
                  <span key={name} className="rounded-md border bg-card px-2 py-0.5 font-mono text-xs">
                    {name}
                  </span>
                ))}
              </div>
            </section>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            {current > 0 && (
              <span className="mr-auto text-xs text-muted-foreground">
                Replaces your current {current} table{current === 1 ? "" : "s"}. Ctrl+Z undoes it.
              </span>
            )}
            <Dialog.Close asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </Dialog.Close>
            <Button onClick={() => void apply()} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Use {selected.name}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
