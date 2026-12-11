import { EXPORT_FORMATS, EXPORT_META, exportSchema } from "@/core/codegen";
import type { ExportFormat } from "@/core/codegen";
import { fileSlug } from "@/lib/download";
import { authed, route } from "@/server/api";
import { HttpError } from "@/server/http";
import { schemaAt, viewableProject } from "@/server/projects/service";

/** GET /api/projects/:id/export?format=sql|prisma|mongoose|json[&version=n] — a downloadable file. */
export const GET = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const { project } = await viewableProject(db, user.id, id);
  const url = new URL(req.url);
  const format = (url.searchParams.get("format") ?? "sql") as ExportFormat;
  if (!EXPORT_FORMATS.includes(format))
    throw new HttpError(400, `Unknown format. Use one of: ${EXPORT_FORMATS.join(", ")}.`);
  const v = url.searchParams.get("version");
  const n = v === null ? "current" : Number(v);
  if (n !== "current" && (!Number.isInteger(n) || n < 1)) throw new HttpError(400, "Invalid version.");

  const meta = EXPORT_META[format];
  const ext = meta.filename.split(".").slice(1).join(".");
  return new Response(exportSchema(await schemaAt(db, project, n), format), {
    headers: {
      "Content-Type": `${meta.mime}; charset=utf-8`,
      "Content-Disposition": `attachment; filename="${fileSlug(project.name)}.${ext}"`,
    },
  });
});
