import { z } from "zod";
import { IMPORT_FORMATS, ImportError, importSchema, MAX_IMPORT_BYTES } from "@/core/import";
import { dialectSchema } from "@/core/schema/zod";
import { clientIp, enforceRateLimit, errorResponse, HttpError, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/import — SQL DDL or a Prisma schema → DraftDB schema JSON.
 * Input is only tokenised and parsed, never executed. Size-capped and
 * rate-limited; the result is validated through the normal op pipeline.
 */

const perMinute = createRateLimiter({ limit: 20, windowMs: 60_000 });

const bodySchema = z.strictObject({
  format: z.enum(IMPORT_FORMATS),
  source: z.string().max(MAX_IMPORT_BYTES, `Input is larger than ${MAX_IMPORT_BYTES / 1024} KB.`),
  dialect: dialectSchema.optional(),
});

export async function POST(req: Request): Promise<Response> {
  try {
    enforceRateLimit(perMinute, clientIp(req));
    const body = await readJson(req, bodySchema, MAX_IMPORT_BYTES + 4096);
    try {
      const r = importSchema(body.source, body.format, body.dialect);
      return json({ schema: r.schema, warnings: r.warnings.slice(0, 100), skipped: r.skipped });
    } catch (e) {
      if (e instanceof ImportError) throw new HttpError(422, e.message);
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
}
