"use client";

import { Dices, Download, GitPullRequest, LayoutTemplate, Upload } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { EXPORT_FORMATS, EXPORT_META, exportSchema } from "@/core/codegen";
import { downloadBlob, downloadText, fileSlug } from "@/lib/download";
import { DARK_THEME, LIGHT_THEME, renderErdSvg, svgToPng } from "@/lib/erd-svg";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

const item =
  "flex cursor-default items-center justify-between gap-6 rounded-md px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground";

/** Import / export menu in the top bar. */
export function ExportMenu() {
  const setImportOpen = useUi((s) => s.setImportOpen);
  const openTemplates = useUi((s) => s.openTemplates);
  const setSeedOpen = useUi((s) => s.setSeedOpen);
  const setGithubOpen = useUi((s) => s.setGithubOpen);
  const projectId = useWorkspace((s) => s.projectId);

  const download = (format: (typeof EXPORT_FORMATS)[number]) => {
    const { schema, projectName } = useWorkspace.getState();
    const meta = EXPORT_META[format];
    const slug = fileSlug(projectName);
    downloadText(`${slug}.${meta.filename.split(".").slice(1).join(".")}`, exportSchema(schema, format), meta.mime);
  };

  const downloadDiagram = async (kind: "svg" | "png") => {
    const { schema, positions, projectName } = useWorkspace.getState();
    if (schema.tables.length === 0 && schema.enums.length === 0) {
      toast.info("Add a table first: the diagram is empty.");
      return;
    }
    const dark = document.documentElement.classList.contains("dark");
    const { svg, width, height } = renderErdSvg(schema, positions, {
      theme: dark ? DARK_THEME : LIGHT_THEME,
      title: projectName,
    });
    const slug = fileSlug(projectName);
    try {
      if (kind === "svg") downloadText(`${slug}.svg`, svg, "image/svg+xml");
      else downloadBlob(`${slug}.png`, await svgToPng(svg, width, height));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't export the diagram.");
    }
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
          <DropdownMenu.Item className={item} onSelect={() => void downloadDiagram("png")}>
            Diagram (PNG)
            <span className="font-mono text-[11px] text-muted-foreground">.png</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={item} onSelect={() => void downloadDiagram("svg")}>
            Diagram (SVG)
            <span className="font-mono text-[11px] text-muted-foreground">.svg</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={item} onSelect={() => setSeedOpen(true)}>
            <span className="flex items-center gap-2">
              <Dices className="size-4" /> Seed data…
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">.sql .json</span>
          </DropdownMenu.Item>
          {projectId && (
            <DropdownMenu.Item className={item} onSelect={() => setGithubOpen(true)}>
              <span className="flex items-center gap-2">
                <GitPullRequest className="size-4" /> Open GitHub PR…
              </span>
            </DropdownMenu.Item>
          )}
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
