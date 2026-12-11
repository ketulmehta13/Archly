"use client";

import { AlertTriangle, Braces, Database, FileText, GitBranch, Loader2, Package, Palette } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/fields";
import { exportSchema } from "@/core/codegen";
import { issuesCsv, plannedIssues } from "@/core/export/issues";
import { specDocument, toHtml, toMarkdown } from "@/core/export/spec-doc";
import { starterFiles } from "@/core/export/starter";
import { createZip } from "@/core/export/zip";
import { MODULE_LABEL } from "@/core/modules/common";
import { openApiJson, openApiYaml } from "@/core/modules/backend/openapi";
import { cssVariables, designTokensJson, tailwindTheme } from "@/core/modules/design/codegen";
import { joinSpec } from "@/core/spec/types";
import { downloadBlob, downloadText, fileSlug } from "@/lib/download";
import { ApiError, api, UPGRADE_URL } from "@/lib/project-api";
import { toastError } from "@/lib/toast-error";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { ScoreRing } from "../health/health-panel";
import { scoreTone, useHealth } from "../health/use-health";

const today = () => new Date().toISOString().slice(0, 10);

/** Prints standalone HTML through a hidden frame: the browser's dialog offers "Save as PDF". */
function printHtml(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  frame.srcdoc = html;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
}

function ExportCard({
  icon,
  title,
  description,
  disabled,
  hint,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  disabled?: boolean;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("surface flex flex-col p-4", disabled && "opacity-60")}>
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-4">{icon}</span>
        <h3 className="text-[15px] font-semibold">{title}</h3>
      </div>
      <p className="mt-2 flex-1 text-[13px] text-muted-foreground">{disabled && hint ? hint : description}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">{children}</div>
    </section>
  );
}

/** Whether the starter .zip is in the plan of the project's workspace (scratch drafts have no plan). */
function useStarterAccess(projectId: string | null) {
  const [plan, setPlan] = useState<{ for: string; allowed: boolean; name: string } | null>(null);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    api
      .billing(projectId)
      .then((b) => live && setPlan({ for: projectId, allowed: b.plan.limits.starterExport, name: b.plan.name }))
      // If the plan can't be read, don't lock the user out of their own export.
      .catch(() => live && setPlan({ for: projectId, allowed: true, name: "" }));
    return () => {
      live = false;
    };
  }, [projectId]);
  const known = plan && plan.for === projectId ? plan : null;
  return {
    allowed: projectId ? known?.allowed === true : false,
    loading: projectId ? known === null : false,
    planName: known?.name ?? "",
    upgradeHref: projectId ? UPGRADE_URL : "/register?plan=pro",
  };
}

function GithubIssuesForm({ projectId, count }: { projectId: string; count: number }) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [repo, setRepo] = useState("");
  const [scope, setScope] = useState<"mvp" | "all">("mvp");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/github/issues`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, repo, scope }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        details?: unknown;
        created?: unknown[];
        failed?: unknown[];
      };
      if (!res.ok) throw new ApiError(res.status, data.error ?? `GitHub request failed (${res.status}).`, data.details);
      const created = data.created?.length ?? 0;
      toast.success(`Created ${created} issue${created === 1 ? "" : "s"} in ${repo}`, {
        description: data.failed?.length ? `${data.failed.length} could not be created.` : undefined,
      });
      setToken("");
      setOpen(false);
    } catch (err) {
      toastError(err, "Couldn't create the issues.");
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <Button size="sm" variant="outline" disabled={count === 0} onClick={() => setOpen(true)}>
        Create on GitHub…
      </Button>
    );
  return (
    <form onSubmit={(e) => void submit(e)} className="mt-1 w-full space-y-2 rounded-lg bg-muted/50 p-3">
      <div className="grid gap-1">
        <Label htmlFor="gh-repo">Repository</Label>
        <Input id="gh-repo" className="h-8 font-mono" placeholder="owner/name" required value={repo} onChange={(e) => setRepo(e.target.value)} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="gh-token">Token with Issues write access</Label>
        <Input
          id="gh-token"
          type="password"
          className="h-8 font-mono"
          required
          autoComplete="off"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <p className="text-[11px] text-muted-foreground">Used for this request only, never stored.</p>
      </div>
      <div className="flex items-center gap-2">
        <Select aria-label="Which features" className="h-8 flex-1" value={scope} onChange={(e) => setScope(e.target.value as "mvp" | "all")}>
          <option value="mvp">MVP features</option>
          <option value="all">All features</option>
        </Select>
        <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" size="sm" className="h-8" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Create
        </Button>
      </div>
    </form>
  );
}

/**
 * The Export step: the health check first (what's still open), then every
 * export of the blueprint. Each download is generated in the browser.
 */
export function ExportView() {
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  const projectName = useWorkspace((s) => s.projectName);
  const projectId = useWorkspace((s) => s.projectId);
  const spec = useMemo(() => joinSpec(schema, extras), [schema, extras]);
  const health = useHealth();
  const issues = useMemo(() => plannedIssues(spec), [spec]);
  const slug = fileSlug(spec.requirements.appName || projectName);
  const open = health.counts.error + health.counts.warning;
  const doc = () => specDocument(spec, { name: projectName, health, date: today() });
  const noTables = spec.database.tables.length === 0;
  const noEndpoints = spec.backend.endpoints.length === 0;

  const starter = useStarterAccess(projectId);

  const downloadStarter = () => {
    if (!starter.allowed) return;
    try {
      const zip = createZip(starterFiles(spec, { name: projectName, health, date: today() }));
      downloadBlob(`${slug}-starter.zip`, new Blob([zip], { type: "application/zip" }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't build the starter project.");
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[960px] flex-col gap-6 px-6 pt-6 pb-16">
        <header>
          <h1 className="text-xl font-semibold tracking-tight">Export</h1>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Check what&apos;s still open, then take the blueprint with you.</p>
        </header>

        <section className="surface flex flex-wrap items-center gap-x-6 gap-y-4 p-4">
          <div className="flex items-center gap-3">
            <div className="relative">
              <ScoreRing score={health.score} size={64} stroke={5} />
              <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold tabular-nums">{health.score}</span>
            </div>
            <div>
              <h2 className="text-[15px] font-semibold">{health.label}</h2>
              <p className="text-[13px] text-muted-foreground">
                {open === 0 ? "No open issues." : `${open} open issue${open === 1 ? "" : "s"}: they're listed in the exported blueprint.`}
              </p>
              {open > 0 && (
                <button
                  type="button"
                  onClick={() => useUi.getState().setRightTab("health")}
                  className="mt-1 text-[13px] font-medium text-primary hover:underline"
                >
                  Review issues
                </button>
              )}
            </div>
          </div>
          <ul className="grid min-w-64 flex-1 grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
            {health.modules.map((m) => (
              <li key={m.module}>
                <button
                  type="button"
                  onClick={() => useUi.getState().setModule(m.module)}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-xs transition-colors hover:bg-muted"
                >
                  <span className="w-24 truncate text-left">{MODULE_LABEL[m.module]}</span>
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                    <span className={cn("block h-full rounded-full bg-current", scoreTone(m.score))} style={{ width: `${m.score}%` }} />
                  </span>
                  <span className="w-7 text-right font-medium tabular-nums">{m.score}</span>
                  {m.issues > 0 && <AlertTriangle className="size-3 text-modified" aria-label={`${m.issues} issues`} />}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <ExportCard icon={<FileText />} title="Spec document" description="The whole blueprint as one document: requirements, data, API, pages, design and open issues.">
            <Button size="sm" variant="outline" onClick={() => downloadText(`${slug}-blueprint.md`, toMarkdown(doc()), "text/markdown")}>
              Markdown
            </Button>
            <Button size="sm" variant="outline" onClick={() => printHtml(toHtml(doc()))}>
              PDF
            </Button>
          </ExportCard>

          <ExportCard
            icon={<Package />}
            title="Starter project"
            description="A Next.js app with every page, an API route per endpoint, the theme and the schema. Runs with npm install, then npm run dev."
          >
            {starter.allowed ? (
              <Button size="sm" onClick={downloadStarter}>
                Download .zip
              </Button>
            ) : starter.loading ? (
              <Button size="sm" disabled>
                <Loader2 className="animate-spin" /> Checking plan
              </Button>
            ) : (
              <div className="flex w-full flex-wrap items-center gap-2">
                <a href={starter.upgradeHref} className={buttonVariants({ size: "sm" })}>
                  {projectId ? "Upgrade to download" : "Sign up to download"}
                </a>
                <span className="text-xs text-muted-foreground">
                  {projectId ? `Not included in the ${starter.planName} plan.` : "Starter projects need a Pro account."}
                </span>
              </div>
            )}
          </ExportCard>

          <ExportCard
            icon={<Braces />}
            title="OpenAPI"
            description="The API contract (OpenAPI 3.1) for client generators, mocks and docs."
            disabled={noEndpoints}
            hint="Add endpoints in the Backend module first."
          >
            <Button size="sm" variant="outline" disabled={noEndpoints} onClick={() => downloadText(`${slug}-openapi.json`, openApiJson(spec), "application/json")}>
              JSON
            </Button>
            <Button size="sm" variant="outline" disabled={noEndpoints} onClick={() => downloadText(`${slug}-openapi.yaml`, openApiYaml(spec), "application/yaml")}>
              YAML
            </Button>
          </ExportCard>

          <ExportCard icon={<Database />} title="Database" description="Create-table SQL for your dialect, or a Prisma schema." disabled={noTables} hint="Add tables in the Database module first.">
            <Button size="sm" variant="outline" disabled={noTables} onClick={() => downloadText(`${slug}.sql`, exportSchema(spec.database, "sql"), "application/sql")}>
              SQL
            </Button>
            <Button size="sm" variant="outline" disabled={noTables} onClick={() => downloadText("schema.prisma", exportSchema(spec.database, "prisma"))}>
              Prisma
            </Button>
          </ExportCard>

          <ExportCard icon={<Palette />} title="Theme" description="The design tokens as CSS variables, a Tailwind v4 theme, or JSON tokens.">
            <Button size="sm" variant="outline" onClick={() => downloadText("theme.css", cssVariables(spec.design), "text/css")}>
              CSS
            </Button>
            <Button size="sm" variant="outline" onClick={() => downloadText("tailwind-theme.css", tailwindTheme(spec.design), "text/css")}>
              Tailwind
            </Button>
            <Button size="sm" variant="outline" onClick={() => downloadText("tokens.json", designTokensJson(spec.design), "application/json")}>
              Tokens
            </Button>
          </ExportCard>

          <ExportCard
            icon={<GitBranch />}
            title="GitHub issues"
            description={`${issues.length} issue${issues.length === 1 ? "" : "s"}: one per feature (MVP first) with its stories as acceptance criteria, plus setup.`}
            disabled={issues.length === 0}
            hint="Add features in Requirements first."
          >
            <Button size="sm" variant="outline" disabled={issues.length === 0} onClick={() => downloadText(`${slug}-issues.json`, `${JSON.stringify(issues, null, 2)}\n`, "application/json")}>
              JSON
            </Button>
            <Button size="sm" variant="outline" disabled={issues.length === 0} onClick={() => downloadText(`${slug}-issues.csv`, issuesCsv(issues), "text/csv")}>
              CSV
            </Button>
            {projectId ? (
              <GithubIssuesForm projectId={projectId} count={issues.length} />
            ) : (
              <span className="self-center text-xs text-muted-foreground">Save to your projects to create them on GitHub.</span>
            )}
          </ExportCard>
        </div>
      </div>
    </div>
  );
}
