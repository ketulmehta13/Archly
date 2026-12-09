"use client";

import { RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { CommentComposer, CommentList, targetTable } from "@/components/comments/comment-ui";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/project-api";
import type { CommentDTO } from "@/lib/project-api";
import { useWorkspace } from "@/stores/workspace";

interface CommentsState {
  projectId: string | null;
  items: CommentDTO[];
  loading: boolean;
  load: (projectId: string) => Promise<void>;
  add: (projectId: string, target: string | null, body: string) => Promise<boolean>;
  remove: (projectId: string, id: string) => Promise<void>;
}

/** Comments on the open project (owner view). Loaded on demand, refreshed by hand or every minute. */
export const useComments = create<CommentsState>()((set, get) => ({
  projectId: null,
  items: [],
  loading: false,
  load: async (projectId) => {
    if (get().projectId !== projectId) set({ projectId, items: [] });
    set({ loading: true });
    try {
      const { comments } = await api.comments(projectId);
      if (get().projectId === projectId) set({ items: comments });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load comments.");
    } finally {
      set({ loading: false });
    }
  },
  add: async (projectId, target, body) => {
    try {
      const { comment } = await api.addComment(projectId, { target, body });
      set((s) => ({ items: [...s.items, comment] }));
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't post the comment.");
      return false;
    }
  },
  remove: async (projectId, id) => {
    try {
      await api.deleteComment(projectId, id);
      set((s) => ({ items: s.items.filter((c) => c.id !== id) }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't delete the comment.");
    }
  },
}));

/** Comment count for the tab badge. */
export function useCommentCount(): number {
  const projectId = useWorkspace((s) => s.projectId);
  const items = useComments((s) => s.items);
  const owner = useComments((s) => s.projectId);
  useEffect(() => {
    if (projectId && owner !== projectId) void useComments.getState().load(projectId);
  }, [projectId, owner]);
  return projectId && owner === projectId ? items.length : 0;
}

export function CommentsPanel() {
  const projectId = useWorkspace((s) => s.projectId);
  const schema = useWorkspace((s) => s.schema);
  const selection = useWorkspace((s) => s.selection);
  const select = useWorkspace((s) => s.select);
  const { items, loading, load, add, remove } = useComments();
  const selectedTable = selection?.kind === "table" ? selection.id : null;
  const [target, setTarget] = useState<string | null>(selectedTable);
  const [onlySelected, setOnlySelected] = useState(true);

  useEffect(() => setTarget(selectedTable), [selectedTable]);
  useEffect(() => {
    if (!projectId) return;
    void load(projectId);
    const t = setInterval(() => void load(projectId), 60_000);
    return () => clearInterval(t);
  }, [projectId, load]);

  const shown = useMemo(
    () =>
      selectedTable && onlySelected ? items.filter((c) => targetTable(schema, c.target) === selectedTable) : items,
    [items, schema, selectedTable, onlySelected],
  );

  if (!projectId)
    return <p className="p-4 text-sm text-muted-foreground">Save this schema to a project to share it and collect comments.</p>;

  const tableName = schema.tables.find((t) => t.id === selectedTable)?.name;

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Comments</h2>
          <p className="text-xs text-muted-foreground">
            {tableName && onlySelected ? (
              <>
                On <span className="font-mono">{tableName}</span> ·{" "}
                <button type="button" className="underline" onClick={() => setOnlySelected(false)}>
                  show all
                </button>
              </>
            ) : (
              <>
                {items.length} comment{items.length === 1 ? "" : "s"}
                {tableName && (
                  <>
                    {" · "}
                    <button type="button" className="underline" onClick={() => setOnlySelected(true)}>
                      only {tableName}
                    </button>
                  </>
                )}
              </>
            )}
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Refresh comments" onClick={() => void load(projectId)}>
          <RefreshCw className={loading ? "animate-spin" : undefined} />
        </Button>
      </div>
      <CommentList
        comments={shown}
        schema={schema}
        onDelete={(c) => void remove(projectId, c.id)}
        onSelectTarget={(id) => select({ kind: "table", id })}
        empty={tableName && onlySelected ? `No comments on ${tableName} yet.` : "No comments yet. Share a link to collect feedback."}
      />
      <CommentComposer
        schema={schema}
        target={target}
        onTargetChange={setTarget}
        onSubmit={(body) => add(projectId, target, body)}
      />
    </div>
  );
}
