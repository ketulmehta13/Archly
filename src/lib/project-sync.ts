import { create } from "zustand";
import { useWorkspace } from "@/stores/workspace";
import type { WorkspaceState } from "@/stores/workspace";
import { api, ApiError } from "./project-api";
import type { ProjectDTO } from "./project-api";

/**
 * Keeps a server project in sync with the editor:
 * - autosaves name / working-copy schema / positions (debounced PATCH),
 * - serialises every write through one queue so requests never race,
 * - tracks the project's `revision` for optimistic concurrency. A 409 means
 *   someone else changed the project: autosave stops and the user reloads.
 */

export type SyncStatus = "saved" | "dirty" | "saving" | "error" | "conflict";

export const useSync = create<{ status: SyncStatus; error: string | null }>()(() => ({
  status: "saved",
  error: null,
}));

const DEBOUNCE_MS = 900;

let projectId: string | null = null;
let revision = 0;
let sent: { schema: unknown; extras: unknown; positions: unknown; name: unknown } = {
  schema: null,
  extras: null,
  positions: null,
  name: null,
};
let timer: ReturnType<typeof setTimeout> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let unsubscribe: (() => void) | null = null;

const setStatus = (status: SyncStatus, error: string | null = null) => useSync.setState({ status, error });

/** Runs `fn` after every earlier write; `fn` gets the current revision. */
export function enqueue<T>(fn: (revision: number) => Promise<T>): Promise<T> {
  const run = queue.then(() => fn(revision));
  queue = run.catch(() => undefined);
  return run;
}

/** Records the server's view after any successful write. */
export function acknowledge(project: Pick<ProjectDTO, "revision">) {
  revision = project.revision;
}

/** Marks the current editor state as what the server has (e.g. after adopting a server schema). */
export function markSynced() {
  const s = useWorkspace.getState();
  sent = { schema: s.schema, extras: s.extras, positions: s.positions, name: s.projectName };
}

export function handleWriteError(e: unknown) {
  if (e instanceof ApiError && e.status === 409) {
    setStatus("conflict", e.message);
    stop(false);
  } else setStatus("error", e instanceof Error ? e.message : "Couldn't save.");
}

function changed(s: WorkspaceState) {
  return (
    s.schema !== sent.schema || s.extras !== sent.extras || s.positions !== sent.positions || s.projectName !== sent.name
  );
}

async function save() {
  timer = null;
  const id = projectId;
  if (!id) return;
  await enqueue(async (rev) => {
    const s = useWorkspace.getState();
    if (useSync.getState().status === "conflict") return;
    // Edits undone back to what the server has: nothing to send, so it's saved.
    if (!changed(s)) return setStatus("saved");
    const body: Parameters<typeof api.updateProject>[1] = { revision: rev };
    if (s.schema !== sent.schema) body.schema = s.schema;
    if (s.extras !== sent.extras) body.spec = s.extras;
    if (s.positions !== sent.positions) body.positions = s.positions;
    if (s.projectName !== sent.name) body.name = s.projectName;
    setStatus("saving");
    try {
      const { project } = await api.updateProject(id, body);
      acknowledge(project);
      sent = { schema: s.schema, extras: s.extras, positions: s.positions, name: s.projectName };
      setStatus(changed(useWorkspace.getState()) ? "dirty" : "saved");
    } catch (e) {
      handleWriteError(e);
    }
  });
  if (useSync.getState().status === "dirty") schedule();
}

function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void save(), DEBOUNCE_MS);
}

/** Saves pending edits now (call before any server-side change so it sees them). */
export async function flush(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (projectId && changed(useWorkspace.getState())) await save();
  await queue;
}

const onBeforeUnload = (e: BeforeUnloadEvent) => {
  const { status } = useSync.getState();
  if (status === "dirty" || status === "saving") e.preventDefault();
};

export function start(project: ProjectDTO) {
  stop();
  projectId = project.id;
  revision = project.revision;
  markSynced();
  setStatus("saved");
  unsubscribe = useWorkspace.subscribe((s) => {
    if (s.projectId !== projectId || s.role === "viewer" || useSync.getState().status === "conflict") return;
    if (changed(s)) {
      if (useSync.getState().status !== "saving") setStatus("dirty");
      schedule();
    }
  });
  window.addEventListener("beforeunload", onBeforeUnload);
}

export function stop(reset = true) {
  unsubscribe?.();
  unsubscribe = null;
  if (timer) clearTimeout(timer);
  timer = null;
  window.removeEventListener("beforeunload", onBeforeUnload);
  if (reset) {
    projectId = null;
    setStatus("saved");
  }
}

