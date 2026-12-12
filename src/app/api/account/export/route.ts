import { exportAccount } from "@/server/account/data";
import { audit } from "@/server/admin/audit";
import { authed, route } from "@/server/api";

/** GET /api/account/export — a JSON download of everything stored about this account (no secrets). */
export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  const data = await exportAccount(db, user);
  await audit(db, user, "account.exported", `user:${user.id}`);
  const day = data.exportedAt.slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="archly-account-${day}.json"`,
    },
  });
});
