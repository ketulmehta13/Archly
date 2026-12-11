import { z } from "zod";
import { specOpsSchema } from "@/core/ops/spec";
import { authed, revisionField, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { commitChange, labelForDraft, ownedProject, toProjectDTO, toVersionDTO } from "@/server/projects/service";

/**
 * POST /api/projects/:id/apply — { ops, messageId?, label?, revision? }
 * Applies (a reviewed subset of) an AI draft to the working copy and records
 * a version. Ops are re-validated against the stored schema.
 */

const bodySchema = z.strictObject({
  ops: specOpsSchema.min(1),
  messageId: z.string().max(64).optional(),
  label: z.string().max(120).optional(),
  revision: revisionField,
});

export const POST = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, bodySchema, 1_000_000);
  const project = await ownedProject(db, user.id, id);
  const label = body.label ?? (await labelForDraft(db, project.id, body.messageId));
  const r = await commitChange(
    db,
    user,
    id,
    { kind: "ops", ops: body.ops },
    { label, source: "ai", revision: body.revision, messageId: body.messageId },
  );
  return json({
    project: toProjectDTO(r.project),
    version: r.version && toVersionDTO(r.version),
    warnings: r.warnings,
  });
});
