"use client";

import { ExternalLink, GitPullRequest, Loader2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SafetyPanel } from "@/components/editor/code/safety-panel";
import { generateMigration } from "@/core/codegen";
import { emptySchema } from "@/core/schema/types";
import { deepEqual } from "@/core/util";
import { api } from "@/lib/project-api";
import { flush } from "@/lib/project-sync";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { readStored, STORAGE_KEYS, writeStored } from "@/lib/storage-keys";

const REPO_KEY = STORAGE_KEYS.githubRepo;
const field =
  "h-8 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

function GithubBody({ projectId }: { projectId: string }) {
  const schema = useWorkspace((s) => s.schema);
  const rowEstimates = useUi((s) => s.rowEstimates);
  const versions = useWorkspace((s) => s.versions);
  const latest = versions.at(-1);
  // Default: everything since the last saved version, or since the one before if nothing changed after it.
  const defaultFrom = latest && !deepEqual(latest.schema, schema) ? latest.n : (versions.at(-2)?.n ?? "empty");
  const [from, setFrom] = useState<number | "empty">(defaultFrom);
  const [repo, setRepo] = useState(() => (typeof window === "undefined" ? "" : (readStored(REPO_KEY) ?? "")));
  const [base, setBase] = useState("");
  const [token, setToken] = useState("");
  const [migrationsDir, setMigrationsDir] = useState("migrations");
  const [prisma, setPrisma] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; number: number; files: string[] } | null>(null);

  const before = from === "empty" ? emptySchema(schema.dialect) : versions.find((v) => v.n === from)?.schema;
  const migration = useMemo(
    () => (before ? generateMigration(before, schema, { rowCounts: rowEstimates }) : null),
    [before, schema, rowEstimates],
  );
  // Danger findings must be confirmed before the PR opens; a different set of dangers needs a new confirmation.
  const dangerKey = (migration?.findings ?? [])
    .filter((f) => f.severity === "danger")
    .map((f) => `${f.code}:${f.message}`)
    .join("\n");
  const [confirmedKey, setConfirmedKey] = useState<string | null>(null);
  const confirmed = dangerKey === "" || confirmedKey === dangerKey;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await flush(); // the server reads the saved working copy
      writeStored(REPO_KEY, repo.trim());
      const r = await api.githubPr(projectId, {
        token: token.trim(),
        repo: repo.trim(),
        ...(base.trim() ? { base: base.trim() } : {}),
        from,
        migrationsDir: migrationsDir.trim() || "migrations",
        prismaPath: prisma ? "prisma/schema.prisma" : null,
        ...(Object.keys(rowEstimates).length ? { rowCounts: rowEstimates } : {}),
      });
      setResult({ url: r.pr.url, number: r.pr.number, files: r.files });
      setToken("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open the pull request.");
    } finally {
      setBusy(false);
    }
  };

  if (result)
    return (
      <div className="mt-5 space-y-3">
        <p className="text-sm">
          Pull request <span className="font-semibold">#{result.number}</span> is open with:
        </p>
        <ul className="list-disc pl-5 font-mono text-xs">
          {result.files.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <a href={result.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-primary underline">
          Open on GitHub <ExternalLink className="size-3.5" />
        </a>
      </div>
    );

  return (
    <form
      className="mt-4 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs font-medium">
          Repository
          <input className={field} placeholder="owner/name" value={repo} onChange={(e) => setRepo(e.target.value)} required />
        </label>
        <label className="space-y-1 text-xs font-medium">
          Base branch
          <input className={field} placeholder="default branch" value={base} onChange={(e) => setBase(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs font-medium">
          Changes since
          <select
            className={field}
            value={String(from)}
            onChange={(e) => setFrom(e.target.value === "empty" ? "empty" : Number(e.target.value))}
          >
            <option value="empty">Empty database (full schema)</option>
            {[...versions].reverse().map((v) => (
              <option key={v.n} value={v.n}>
                v{v.n} · {v.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          Migrations folder
          <input className={field} value={migrationsDir} onChange={(e) => setMigrationsDir(e.target.value)} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={prisma} onChange={(e) => setPrisma(e.target.checked)} /> Also update{" "}
        <span className="font-mono">prisma/schema.prisma</span>
      </label>
      <label className="block space-y-1 text-xs font-medium">
        GitHub token
        <input
          className={field}
          type="password"
          autoComplete="off"
          placeholder="github_pat_… or ghp_…"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          required
        />
        <span className="block font-normal text-muted-foreground">
          A{" "}
          <a
            href="https://github.com/settings/personal-access-tokens/new"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            fine-grained token
          </a>{" "}
          with Contents and Pull requests write access to this repository. Used for this request only; never stored.
        </span>
      </label>

      <div className="rounded-lg border bg-muted/40 p-3 text-xs">
        {migration && migration.statements.length > 0 ? (
          <>
            <p>
              <span className="font-medium">{migration.statements.length}</span> migration statement
              {migration.statements.length === 1 ? "" : "s"} from{" "}
              {from === "empty" ? "an empty database" : `v${from}`} to the current schema.
            </p>
            {migration.findings.length > 0 && (
              <div className="mt-2">
                <SafetyPanel
                  findings={migration.findings}
                  confirmed={confirmed}
                  onConfirmedChange={(v) => setConfirmedKey(v ? dangerKey : null)}
                  action="open this pull request"
                />
              </div>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">No changes since that version. Pick an earlier one.</p>
        )}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={busy || !migration?.statements.length || !confirmed || !repo.trim() || !token.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : <GitPullRequest />} Open pull request
        </Button>
      </div>
    </form>
  );
}

/** Opens a GitHub PR with the migration and schema.prisma (projects only). */
export function GithubDialog() {
  const open = useUi((s) => s.githubOpen);
  const setOpen = useUi((s) => s.setGithubOpen);
  const projectId = useWorkspace((s) => s.projectId);
  if (!projectId) return null;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(94vw,620px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-card p-5 text-card-foreground shadow-xl">
          <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
            <GitPullRequest className="size-4 text-primary" aria-hidden /> Open a GitHub pull request
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            Creates a branch with a timestamped migration file and the regenerated Prisma schema, then opens a PR for
            review.
          </Dialog.Description>
          {open && <GithubBody projectId={projectId} />}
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
