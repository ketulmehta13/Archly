import { route } from "@/server/api";
import { clearedSessionHeaders } from "@/server/auth";
import { json } from "@/server/http";

/** POST /api/auth/logout — clears the session cookie (and the pre-rename one). */
export const POST = route(async () => json({ ok: true }, { headers: clearedSessionHeaders() }));
