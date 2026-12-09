"use client";

import { Download, LayoutTemplate, Upload } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { EXPORT_FORMATS, EXPORT_META, exportSchema } from "@/core/codegen";
import { downloadText, fileSlug } from "@/lib/download";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

const item =
  "flex cursor-default items-center justify-between gap-6 rounded-md px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground";

/** Import / export menu in the top bar. */
export function ExportMenu() {
  const setImportOpen = useUi((s) => s.setImportOpen);
  const openTemplates = useUi((s) => s.openTemplates);

  const download = (format: (typeof EXPORT_FORMATS)[number]) => {
    const { schema, projectName } = useWorkspace.getState();
    const meta = EXPORT_META[format];
    const slug = fileSlug(projectName);
    downloadText(`${slug}.${meta.filename.split(".").slice(1).join(".")}`, exportSchema(schema, format), meta.mime);
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="outline" size="sm" className="h-8">
          <Download /> Export
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 min-w-52 rounded-lg border bg-card p-1 text-card-foreground shadow-lg"
        >
          <DropdownMenu.Label className="px-2 py-1 text-[11px] font-medium text-muted-foreground uppercase">
            Download
          </DropdownMenu.Label>
          {EXPORT_FORMATS.map((f) => (
            <DropdownMenu.Item key={f} className={item} onSelect={() => download(f)}>
              {EXPORT_META[f].label}
              <span className="font-mono text-[11px] text-muted-foreground">
                .{EXPORT_META[f].filename.split(".").slice(1).join(".")}
              </span>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item className={item} onSelect={() => setImportOpen(true)}>
            <span className="flex items-center gap-2">
              <Upload className="size-4" /> Import…
            </span>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={item} onSelect={() => openTemplates()}>
            <span className="flex items-center gap-2">
              <LayoutTemplate className="size-4" /> Start from a template…
            </span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
