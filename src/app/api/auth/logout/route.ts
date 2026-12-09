import { route } from "@/server/api";
import { clearedSessionCookie } from "@/server/auth";
import { json } from "@/server/http";

/** POST /api/auth/logout — clears the session cookie. */
export const POST = route(async () => json({ ok: true }, { headers: { "Set-Cookie": clearedSessionCookie() } }));
