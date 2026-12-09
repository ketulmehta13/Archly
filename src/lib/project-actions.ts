import { toast } from "sonner";
import type { Op } from "@/core/ops/types";
import type { Schema } from "@/core/schema/types";
import { deepEqual } from "@/core/util";
import { useWorkspace } from "@/stores/workspace";
import { api } from "./project-api";
import type { ProjectDTO, VersionDTO } from "./project-api";
import { acknowledge, enqueue, flush, handleWriteError, markSynced } from "./project-sync";

/**
 * Version-creating actions that behave the same in both modes: local
 * (/try, versions in localStorage) or a server project (versions on the
 * server; the server's resulting schema is adopted so ids stay identical).
 */

const projectId = () => useWorkspace.getState().projectId;

/** Adopts the server's schema (undoable) and appends the new version. */
function adopt(project: ProjectDTO, version: VersionDTO | null, label: string) {
  const ws = useWorkspace.getState();
  acknowledge(project);
  // Identical content (e.g. a plain checkpoint): keep the local object, no undo step.
  if (!deepEqual(project.schema, ws.schema)) ws.adoptSchema(project.schema, label);
  const schema = useWorkspace.getState().schema;
  if (version) ws.setVersions([...ws.versions, { ...version, schema }].slice(-100));
  markSynced();
}

async function remote<T extends { project: ProjectDTO; version: VersionDTO | null }>(
  call: (revision: number) => Promise<T>,
  label: string,
): Promise<T | null> {
  await flush();
  try {
    const r = await enqueue(call);
    adopt(r.project, r.version, label);
    return r;
  } catch (e) {
    handleWriteError(e);
    toast.error(e instanceof Error ? e.message : "Something went wrong");
    return null;
  }
}

export async function saveVersion(label: string): Promise<boolean> {
  const id = projectId();
  if (!id) {
    useWorkspace.getState().saveVersion(label, "manual");
    return true;
  }
  const r = await remote((revision) => api.manual(id, { label, revision }), label);
  return r !== null;
}

export async function restoreVersion(n: number): Promise<boolean> {
  const id = projectId();
  if (!id) {
    useWorkspace.getState().restoreVersion(n);
    return true;
  }
  return (await remote((revision) => api.restore(id, n, revision), `Restore v${n}`)) !== null;
}

export async function importSchema(schema: Schema, label: string): Promise<boolean> {
  const id = projectId();
  if (!id) {
    useWorkspace.getState().replaceSchema(schema, label);
    return true;
  }
  const r = await remote((revision) => api.manual(id, { label, schema, source: "import", revision }), label);
  if (r) useWorkspace.getState().requestLayout();
  return r !== null;
}

/** Applies a reviewed AI draft on the server (which re-validates it) and records a version. */
export async function applyDraftRemote(messageId: string, ops: Op[], label: string): Promise<boolean> {
  const id = projectId();
  if (!id) return false;
  return (await remote((revision) => api.apply(id, { ops, messageId, revision }), label)) !== null;
}
