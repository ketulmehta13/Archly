import { z } from "zod";
import { specOpsSchema } from "@/core/ops/spec";
import { schemaSchema } from "@/core/schema/zod";
import { authed, revisionField, route } from "@/server/api";
import { HttpError, json, readJson } from "@/server/http";
import { commitChange, toProjectDTO, toVersionDTO } from "@/server/projects/service";
import type { ChangeInput } from "@/server/projects/service";

/**
 * POST /api/projects/:id/manual — records a version from a manual change:
 *   { ops }    apply ops, then version
 *   { schema } replace the schema (import), then version
 *   {}         checkpoint the current working copy (no-op if unchanged)
 */

const bodySchema = z.strictObject({
  label: z.string().max(120).default("Manual checkpoint"),
  ops: specOpsSchema.optional(),
  schema: schemaSchema.optional(),
  source: z.enum(["manual", "import"]).default("manual"),
  revision: revisionField,
});

export const POST = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, bodySchema, 2_000_000);
  if (body.ops && body.schema) throw new HttpError(400, "Send either ops or schema, not both.");
  const change: ChangeInput = body.ops
    ? { kind: "ops", ops: body.ops }
    : body.schema
      ? { kind: "schema", schema: body.schema }
      : { kind: "checkpoint" };
  const r = await commitChange(db, user, id, change, { label: body.label, source: body.source, revision: body.revision });
  return json({
    project: toProjectDTO(r.project),
    version: r.version && toVersionDTO(r.version),
    warnings: r.warnings,
  });
});
