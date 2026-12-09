import type { z } from "zod";
import type { RateLimiter } from "./rate-limit";

/** Small helpers shared by route handlers: JSON errors, body parsing, limits. */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function json(data: unknown, init?: ResponseInit): Response {
  return Response.json(data, init);
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError)
    return Response.json(
      { error: e.message, ...(e.details !== undefined ? { details: e.details } : {}) },
      { status: e.status, headers: e.headers },
    );
  console.error(e);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

/** Reads and validates a JSON body, rejecting anything over `maxBytes`. */
export async function readJson<T>(req: Request, schema: z.ZodType<T>, maxBytes = 1_000_000): Promise<T> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpError(413, "Request body is too large.");
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "Request body is too large.");

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    throw new HttpError(
      400,
      "Invalid request body.",
      parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  return parsed.data;
}

/** Best-effort client address (behind Vercel / a proxy the first forwarded hop). */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "local";
}

export function enforceRateLimit(limiter: RateLimiter, key: string, what = "AI requests"): void {
  const r = limiter.check(key);
  if (!r.ok) {
    const seconds = Math.max(1, Math.ceil(r.retryAfterMs / 1000));
    throw new HttpError(429, `Too many ${what}. Try again in ${seconds}s.`, undefined, {
      "Retry-After": String(seconds),
    });
  }
}
