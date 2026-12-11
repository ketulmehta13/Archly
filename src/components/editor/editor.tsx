"use client";

import { ReactFlowProvider } from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Toaster } from "sonner";
import { useIsDark } from "@/components/theme";
import { ConfirmDialog, TooltipProvider } from "@/components/ui/overlays";
import { dropEnumOps, dropTableOps, enumUsages } from "@/core/ops/builders";
import { findTemplate } from "@/core/templates";
import { deepEqual } from "@/core/util";
import { starterSchema } from "@/lib/starter";
import { runOps } from "@/lib/run-ops";
import { inModule, useChat } from "@/stores/chat";
import { moduleProgress } from "@/core/spec/progress";
import { joinSpec } from "@/core/spec/types";
import type { ChatMessage } from "@/lib/chat-history";
import type { ProjectDTO, VersionDTO } from "@/lib/project-api";
import { start as startSync, stop as stopSync } from "@/lib/project-sync";
import { pausePersistence } from "@/lib/storage";
import { cn, isTypingTarget } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { SchemaCanvas } from "./canvas/schema-canvas";
import { AskAiBar } from "./chat/ask-ai-bar";
import { ChatDock } from "./chat/chat-dock";
import { DraftBar } from "./review/draft-bar";
import { ImportDialog } from "./io/import-dialog";
import { GithubDialog } from "./github/github-dialog";
import { SeedDialog } from "./io/seed-dialog";
import { applyTemplate, TemplatesDialog } from "./io/templates-dialog";
import { hasModuleCode } from "./code/module-code-panel";
import { ModuleBar } from "./module-bar";
import { BackendView } from "./modules/backend-view";
import { FrontendView } from "./modules/frontend-view";
import { DesignView } from "./modules/design-view";
import { RequirementsView } from "./modules/requirements-view";
import { SidePanel } from "./side-panel";
import { TopBar } from "./top-bar";

function DeleteConfirm() {
  const pending = useUi((s) => s.pendingDelete);
  const requestDelete = useUi((s) => s.requestDelete);
  const schema = useWorkspace((s) => s.schema);

  const table = pending?.kind === "table" ? schema.tables.find((t) => t.id === pending.id) : undefined;
  const def = pending?.kind === "enum" ? schema.enums.find((e) => e.id === pending.id) : undefined;
  const name = table?.name ?? def?.name ?? "";
  const affected = table
    ? schema.relations.filter((r) => r.to.tableId === table.id || r.from.tableId === table.id).map((r) => r.name)
    : [];
  const usedBy = def ? enumUsages(schema, def.id).map(({ table: t, column: c }) => `${t.name}.${c.name}`) : [];

  return (
    <ConfirmDialog
      open={Boolean(table ?? def)}
      onOpenChange={(open) => !open && requestDelete(null)}
      title={`Delete ${table ? "table" : "enum"} "${name}"?`}
      description={
        <>
          {affected.length > 0 ? (
            <p>
              This also removes {affected.length} relation{affected.length > 1 ? "s" : ""}:{" "}
              <span className="font-mono">{affected.join(", ")}</span>.
            </p>
          ) : usedBy.length > 0 ? (
            <p>
              {usedBy.length === 1 ? "This column uses it and" : "These columns use it and"} will become plain text
              (string): <span className="font-mono">{usedBy.join(", ")}</span>. Their values and defaults are kept.
            </p>
          ) : (
            <p>Nothing else references it.</p>
          )}
          <p className="mt-1">You can undo this with Ctrl+Z.</p>
        </>
      }
      confirmLabel="Delete"
      destructive
      onConfirm={() => {
        const s = useWorkspace.getState().schema;
        if (table) runOps(dropTableOps(s, table.id), `Delete table ${table.name}`);
        else if (def) runOps(dropEnumOps(s, def.id), `Delete enum ${def.name}`);
        requestDelete(null);
      }}
    />
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      // Ctrl/⌘ K opens or closes the AI chat from anywhere, even while typing.
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useUi.getState().toggleChat();
        return;
      }
      if (isTypingTarget(e.target)) return;
      const ws = useWorkspace.getState();
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) ws.redo();
        else ws.undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        ws.redo();
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        ws.selection &&
        useUi.getState().module === "database"
      ) {
        e.preventDefault();
        useUi.getState().requestDelete(ws.selection.kind === "enum" ? ws.selection : { kind: "table", id: ws.selection.id });
      } else if (e.key === "Escape") {
        // Below 1280px the chat is an overlay drawer: Esc closes it first.
        if (useUi.getState().chatOpen && window.innerWidth < 1280) useUi.getState().closeChat();
        else if (useChat.getState().reviewing) useChat.getState().exitReview();
        else ws.select(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/**
 * Opens the chat by itself only on a module's first visit in this session while
 * it is still empty (sending from a button elsewhere also opens it: see the
 * chat store). It also leaves a draft preview that belongs to another module.
 */
function useChatAutoOpen(hydrated: boolean) {
  const module = useUi((s) => s.module);
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  const viewer = useWorkspace((s) => s.role === "viewer");
  const empty = useMemo(
    () => moduleProgress(joinSpec(schema, extras))[module].status === "empty",
    [schema, extras, module],
  );
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (!hydrated || seen.current.has(module)) return;
    seen.current.add(module);
    if (empty && !viewer) useUi.getState().revealChat();
  }, [hydrated, module, empty, viewer]);

  useEffect(() => {
    const chat = useChat.getState();
    const reviewed = chat.messages.find((m) => m.id === chat.reviewing);
    if (reviewed && !inModule(module)(reviewed)) chat.exitReview();
  }, [module]);
}

export interface InitialProject {
  project: ProjectDTO;
  versions: VersionDTO[];
  messages: ChatMessage[];
}

/** The schema editor: the local /try workspace, or a server project when `initial` is given. */
export function Editor({ initial, template }: { initial?: InitialProject; template?: string }) {
  const [hydrated, setHydrated] = useState(false);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const rightTab = useUi((s) => s.rightTab);
  const module = useUi((s) => s.module);
  const dark = useIsDark();
  useShortcuts();
  useChatAutoOpen(hydrated);

  useEffect(() => {
    useUi.getState().loadPanels();
    if (initial) {
      const { project, versions, messages } = initial;
      pausePersistence(true);
      useWorkspace.getState().loadProject({
        id: project.id,
        name: project.name,
        schema: project.schema,
        extras: project.spec,
        role: project.role,
        positions: project.positions,
        versions,
      });
      useChat.getState().load(messages);
      pausePersistence(false);
      startSync(project);
      setHydrated(true);
      return () => stopSync();
    }
    // Leaving a server project: drop it (without touching saved local data), then load the local workspace.
    if (useWorkspace.getState().projectId) {
      pausePersistence(true);
      useChat.getState().load([]);
      useWorkspace.getState().detachProject();
    }
    void Promise.all([useWorkspace.persist.rehydrate(), useChat.persist.rehydrate()]).then(() => {
      pausePersistence(false);
      setHydrated(true);
      // /try?template=… (from the template gallery): apply straight away on an empty
      // canvas, otherwise let the user confirm replacing their work.
      if (template && findTemplate(template)) {
        const ws = useWorkspace.getState();
        // The untouched starter is not the user's work, so it is replaced without asking.
        const untouched = ws.versions.length <= 1 && deepEqual(ws.schema, starterSchema());
        if (ws.schema.tables.length === 0 || untouched) void applyTemplate(template);
        else useUi.getState().openTemplates(template);
        window.history.replaceState(null, "", window.location.pathname);
      }
    });
  }, [initial, template]);

  return (
    <ReactFlowProvider>
      <TooltipProvider delayDuration={300}>
        <div className="flex h-dvh flex-col bg-background">
          <TopBar />
          {hydrated && <ModuleBar />}
          <div className="relative flex min-h-0 flex-1">
            {hydrated && <ChatDock />}
            <main className="relative flex min-w-0 flex-1 flex-col bg-canvas" aria-busy={!hydrated}>
              {hydrated ? (
                module === "database" ? (
                  <>
                    <SchemaCanvas />
                    <DraftBar floating />
                    <AskAiBar floating />
                  </>
                ) : (
                  <>
                    <DraftBar />
                    <div className="min-h-0 flex-1">
                      {module === "requirements" ? (
                        <RequirementsView />
                      ) : module === "frontend" ? (
                        <FrontendView />
                      ) : module === "design" ? (
                        <DesignView />
                      ) : (
                        <BackendView />
                      )}
                    </div>
                    <AskAiBar />
                  </>
                )
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  Loading your draft…
                </div>
              )}
            </main>
            {inspectorOpen && hydrated && (
              <aside
                aria-label="Side panel"
                className={cn(
                  "shrink-0 border-l bg-card transition-[width] duration-150",
                  rightTab === "code" && (module === "database" || hasModuleCode(module))
                    ? "w-[min(560px,45vw)]"
                    : "w-[340px]",
                  "max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-10 max-lg:shadow-xl",
                )}
              >
                <SidePanel />
              </aside>
            )}
          </div>
        </div>
        <DeleteConfirm />
        <ImportDialog />
        <TemplatesDialog />
        <SeedDialog />
        <GithubDialog />
        <Toaster theme={dark ? "dark" : "light"} position="bottom-center" richColors closeButton />
      </TooltipProvider>
    </ReactFlowProvider>
  );
}
