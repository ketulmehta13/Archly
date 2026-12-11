"use client";

import { Eye, MessageSquare, Minus, Plus, Scan } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast, Toaster } from "sonner";
import { Logo } from "@/components/brand/logo";
import { CommentComposer, CommentList, targetTable } from "@/components/comments/comment-ui";
import { ThemeToggle, useIsDark } from "@/components/theme";
import { Button, buttonVariants } from "@/components/ui/button";
import { generateSql } from "@/core/codegen/sql";
import type { Dialect, Schema } from "@/core/schema/types";
import { DARK_THEME, LIGHT_THEME, renderErdSvg } from "@/lib/erd-svg";
import type { Positions } from "@/lib/graph";
import { shareApi } from "@/lib/project-api";
import type { CommentDTO, ShareRole } from "@/lib/project-api";
import { cn } from "@/lib/utils";
import { readStored, STORAGE_KEYS, writeStored } from "@/lib/storage-keys";

export interface SharedViewProps {
  token: string;
  role: ShareRole;
  project: { name: string; dialect: Dialect; schema: Schema; positions: Positions; updatedAt: number };
  comments: CommentDTO[];
  viewer: { name: string } | null;
}

const NAME_KEY = STORAGE_KEYS.guestName;

export function SharedView({ token, role, project, comments: initial, viewer }: SharedViewProps) {
  const dark = useIsDark();
  const [comments, setComments] = useState(initial);
  const [tab, setTab] = useState<"comments" | "sql">("comments");
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [guestName, setGuestName] = useState("");
  const canComment = role === "comment";
  const { schema } = project;

  useEffect(() => {
    // Restore the remembered guest name (browser storage is only readable after mount).
    setGuestName(readStored(NAME_KEY) ?? "");
  }, []);

  const { svg, width, height } = useMemo(
    () => renderErdSvg(schema, project.positions, { theme: dark ? DARK_THEME : LIGHT_THEME }),
    [schema, project.positions, dark],
  );
  const sql = useMemo(() => generateSql(schema), [schema]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of comments) {
      const t = targetTable(schema, c.target);
      if (t) m.set(t, (m.get(t) ?? 0) + 1);
    }
    return m;
  }, [comments, schema]);
  const shown = selected ? comments.filter((c) => targetTable(schema, c.target) === selected) : comments;
  const selectedName = schema.tables.find((t) => t.id === selected)?.name;

  const post = async (body: string) => {
    try {
      const name = guestName.trim();
      if (!viewer && name) writeStored(NAME_KEY, name);
      const { comment } = await shareApi.addComment(token, {
        target: selected,
        body,
        ...(viewer ? {} : { authorName: name }),
      });
      setComments((c) => [...c, comment]);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't post the comment.");
      return false;
    }
  };

  const remove = async (c: CommentDTO) => {
    try {
      await shareApi.deleteComment(token, c.id);
      setComments((all) => all.filter((x) => x.id !== c.id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't delete the comment.");
    }
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b bg-card/80 px-4 backdrop-blur">
        <Link href="/" aria-label="Archly home">
          <Logo />
        </Link>
        <div className="mx-1 h-5 w-px bg-border" aria-hidden />
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold">{project.name}</h1>
          <p className="text-[11px] text-muted-foreground">
            {project.dialect === "mysql" ? "MySQL" : "PostgreSQL"} · {schema.tables.length} tables · updated{" "}
            {new Date(project.updatedAt).toISOString().slice(0, 10)}
          </p>
        </div>
        <span className="ml-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
          {canComment ? <MessageSquare className="size-3" /> : <Eye className="size-3" />}
          {canComment ? "Can comment" : "View only"}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {!viewer && (
            <Link href={`/login?next=${encodeURIComponent(`/s/${token}`)}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Sign in
            </Link>
          )}
          <Link href="/try" className={buttonVariants({ size: "sm" })}>
            Design your own
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <main id="main" tabIndex={-1} className="relative min-h-[50dvh] flex-1 overflow-auto bg-muted/30 outline-none">
          <div
            role="img"
            aria-label={`Diagram of ${project.name}`}
            className="origin-top-left p-6 [&_[data-table-id]]:cursor-pointer"
            style={{ width: width * zoom + 48, height: height * zoom + 48 }}
            onClick={(e) => {
              const id = (e.target as Element).closest("[data-table-id]")?.getAttribute("data-table-id") ?? null;
              setSelected(id === selected ? null : id);
              if (id) setTab("comments");
            }}
          >
            {selected && (
              <style>{`[data-table-id="${CSS.escape(selected)}"] > rect:first-of-type { stroke: var(--primary); stroke-width: 2.5px; }`}</style>
            )}
            <div
              style={{ width, height, transform: `scale(${zoom})`, transformOrigin: "0 0" }}
              className="rounded-xl shadow-sm"
              // The SVG is generated locally from the schema; every name is XML-escaped.
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
          <div className="fixed bottom-4 left-4 z-10 flex flex-col overflow-hidden rounded-lg border bg-card shadow-sm md:absolute">
            <Button variant="ghost" size="icon-sm" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, z + 0.25))}>
              <Plus />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))}>
              <Minus />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Reset zoom" onClick={() => setZoom(1)}>
              <Scan />
            </Button>
          </div>
        </main>

        <aside className="flex w-full shrink-0 flex-col border-t md:w-[400px] md:border-t-0 md:border-l">
          <div role="tablist" aria-label="Details" className="flex h-11 shrink-0 items-end gap-1 border-b px-2">
            {(
              [
                ["comments", `Comments${comments.length ? ` (${comments.length})` : ""}`],
                ["sql", "SQL"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "-mb-px border-b-2 px-3 py-2 text-xs font-medium",
                  tab === id ? "border-primary" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === "sql" ? (
            <pre className="min-h-0 flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed">{sql}</pre>
          ) : (
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[11px]",
                    selected === null ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground",
                  )}
                >
                  All
                </button>
                {schema.tables.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelected(t.id === selected ? null : t.id)}
                    className={cn(
                      "rounded-full border px-2 py-0.5 font-mono text-[11px]",
                      selected === t.id ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.name}
                    {counts.get(t.id) ? <span className="ml-1 font-sans font-semibold">{counts.get(t.id)}</span> : null}
                  </button>
                ))}
              </div>
              <CommentList
                comments={shown}
                schema={schema}
                onDelete={viewer ? (c) => void remove(c) : undefined}
                onSelectTarget={setSelected}
                empty={selectedName ? `No comments on ${selectedName} yet.` : "No comments yet."}
              />
              {canComment ? (
                <CommentComposer
                  schema={schema}
                  target={selected}
                  onTargetChange={setSelected}
                  askName={viewer ? undefined : { value: guestName, onChange: setGuestName }}
                  onSubmit={post}
                />
              ) : (
                <p className="text-xs text-muted-foreground">This link is view-only. Ask the owner for a comment link to leave feedback.</p>
              )}
              <p className="text-[11px] text-muted-foreground">Tip: click a table in the diagram to see or add its comments.</p>
            </div>
          )}
        </aside>
      </div>
      <Toaster theme={dark ? "dark" : "light"} position="bottom-center" richColors closeButton />
    </div>
  );
}
