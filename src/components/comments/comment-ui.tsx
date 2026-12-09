"use client";

import { MessageSquare, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Schema } from "@/core/schema/types";
import type { CommentDTO } from "@/lib/project-api";
import { cn } from "@/lib/utils";

/** "users" or "users.email" for a comment target, or null when it no longer exists. */
export function targetLabel(schema: Schema, target: string | null): string | null {
  if (!target) return null;
  for (const t of schema.tables) {
    if (t.id === target) return t.name;
    const c = t.columns.find((c) => c.id === target);
    if (c) return `${t.name}.${c.name}`;
  }
  return null;
}

/** The table a target belongs to (a column target counts for its table). */
export function targetTable(schema: Schema, target: string | null): string | null {
  if (!target) return null;
  return schema.tables.find((t) => t.id === target || t.columns.some((c) => c.id === target))?.id ?? null;
}

const timeAgo = (ms: number) => {
  const s = Math.max(1, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return new Date(ms).toISOString().slice(0, 10);
};

export function CommentItem({
  comment,
  schema,
  onDelete,
  onSelectTarget,
}: {
  comment: CommentDTO;
  schema: Schema;
  onDelete?: () => void;
  onSelectTarget?: (tableId: string) => void;
}) {
  const label = targetLabel(schema, comment.target);
  const table = targetTable(schema, comment.target);
  return (
    <li className="group rounded-lg border bg-card p-3 text-sm">
      <div className="flex items-center gap-2 text-xs">
        <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary uppercase">
          {comment.authorName.slice(0, 1)}
        </span>
        <span className="font-medium">{comment.authorName}</span>
        <span className="text-muted-foreground" suppressHydrationWarning>
          {timeAgo(comment.createdAt)}
        </span>
        {comment.mine && onDelete && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Delete comment"
            className="ml-auto size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>
      {comment.target && (
        <button
          type="button"
          disabled={!table || !onSelectTarget}
          onClick={() => table && onSelectTarget?.(table)}
          className={cn(
            "mt-1.5 rounded border px-1.5 py-0.5 font-mono text-[11px]",
            label ? "enabled:hover:border-primary enabled:hover:text-primary" : "text-muted-foreground line-through",
          )}
        >
          {label ?? "deleted table"}
        </button>
      )}
      <p className="mt-1.5 break-words whitespace-pre-wrap">{comment.body}</p>
    </li>
  );
}

export function CommentList({
  comments,
  schema,
  onDelete,
  onSelectTarget,
  empty,
}: {
  comments: CommentDTO[];
  schema: Schema;
  onDelete?: (c: CommentDTO) => void;
  onSelectTarget?: (tableId: string) => void;
  empty: string;
}) {
  if (comments.length === 0)
    return (
      <div className="flex flex-col items-center rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
        <MessageSquare className="mb-2 size-5" aria-hidden />
        {empty}
      </div>
    );
  return (
    <ul className="space-y-2">
      {comments.map((c) => (
        <CommentItem
          key={c.id}
          comment={c}
          schema={schema}
          onDelete={onDelete && (() => onDelete(c))}
          onSelectTarget={onSelectTarget}
        />
      ))}
    </ul>
  );
}

export function CommentComposer({
  schema,
  target,
  onTargetChange,
  askName,
  onSubmit,
}: {
  schema: Schema;
  target: string | null;
  onTargetChange: (target: string | null) => void;
  /** Guests on a share link give a display name. */
  askName?: { value: string; onChange: (name: string) => void };
  onSubmit: (body: string) => Promise<boolean>;
}) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!body.trim() || busy) return;
    setBusy(true);
    if (await onSubmit(body)) setBody("");
    setBusy(false);
  };
  const tableTarget = targetTable(schema, target);

  return (
    <form
      className="space-y-2 rounded-lg border bg-background p-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Comment on"
          value={tableTarget ?? ""}
          onChange={(e) => onTargetChange(e.target.value || null)}
          className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-xs"
        >
          <option value="">Whole schema</option>
          {schema.tables.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        {askName && (
          <input
            aria-label="Your name"
            placeholder="Your name"
            value={askName.value}
            maxLength={60}
            onChange={(e) => askName.onChange(e.target.value)}
            className="h-7 w-32 rounded-md border border-input bg-background px-2 text-xs"
          />
        )}
      </div>
      <textarea
        aria-label="Comment"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void submit();
          }
        }}
        maxLength={2000}
        rows={3}
        placeholder="Leave a comment…"
        className="w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-muted-foreground">Ctrl Enter to post</span>
        <Button size="sm" type="submit" disabled={!body.trim() || busy || (askName && !askName.value.trim())}>
          <Send /> Comment
        </Button>
      </div>
    </form>
  );
}
