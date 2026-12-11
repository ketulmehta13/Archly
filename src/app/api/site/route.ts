import { toPublicSite } from "@/core/site";
import { getSettings } from "@/server/admin/settings";
import { getDb } from "@/server/db";
import { errorResponse, json } from "@/server/http";

/**
 * GET /api/site — what every visitor may know about the site's settings:
 * the announcement banner, hidden templates and design presets, landing copy
 * and feature switches. Admin-only parts (AI instructions) are never included.
 */
export async function GET(): Promise<Response> {
  try {
    return json({ site: toPublicSite(await getSettings(await getDb())) }, { headers: { "Cache-Control": "private, max-age=30" } });
  } catch (e) {
    return errorResponse(e);
  }
}
