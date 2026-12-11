import { generateMigration } from "@/core/codegen";
import { authed, route } from "@/server/api";
import { HttpError, json } from "@/server/http";
import { schemaAt, viewableProject } from "@/server/projects/service";

/**
 * GET /api/projects/:id/diff?from=3&to=current — migration SQL between two
 * versions (or a version and the working copy). Add `format=sql` for plain text.
 */

const ref = (v: string | null, fallback: number | "current"): number | "current" => {
  if (v === null || v === "") return fallback;
  if (v === "current") return "current";
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "Invalid version reference.");
  return n;
};

export const GET = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const { project } = await viewableProject(db, user.id, id);
  const url = new URL(req.url);
  const from = ref(url.searchParams.get("from"), project.currentVersion);
  const to = ref(url.searchParams.get("to"), "current");
  const m = generateMigration(await schemaAt(db, project, from), await schemaAt(db, project, to));
  if (url.searchParams.get("format") === "sql")
    return new Response(m.sql, { headers: { "Content-Type": "application/sql; charset=utf-8" } });
  return json({ from, to, ...m });
});
