import { beforeEach, describe, expect, it } from "vitest";
import * as adminRoute from "@/app/api/admin/[section]/route";
import { DEFAULT_EMAILS, PREVIEW_VALUES, renderEmail, renderTemplate } from "@/core/emails";
import { DEFAULT_FAQ, toPublicSite } from "@/core/site";
import { getSettings, updateSettings } from "@/server/admin/settings";
import { authSecret, createSessionToken } from "@/server/auth/session";
import { listPlans, pagePlans, updatePlan } from "@/server/billing/service";
import { setDbForTests } from "@/server/db";
import type { Db, UserRecord } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { HttpError } from "@/server/http";
import { sendTemplateEmailOnce } from "@/server/notify";

let db: Db;
const admin: UserRecord = { id: "root", email: "root@example.com", name: "Root", passwordHash: "x", createdAt: 1, role: "admin" };

beforeEach(async () => {
  db = await createMemoryDb();
  setDbForTests(db);
  await db.users.insert({ ...admin });
});

async function status(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
}

describe("landing FAQ", () => {
  it("starts from the built-in questions and is public", async () => {
    const s = await getSettings(db);
    expect(s.faq).toEqual(DEFAULT_FAQ);
    expect(toPublicSite(s).faq).toEqual(DEFAULT_FAQ);
  });

  it("saves an edited list, trims it, and refuses empty entries", async () => {
    const s = await updateSettings(db, admin, { faq: [{ q: "  Is it free? ", a: " Yes. " }] });
    expect(s.faq).toEqual([{ q: "Is it free?", a: "Yes." }]);
    expect(await status(updateSettings(db, admin, { faq: [{ q: "Q", a: "  " }] }))).toBe(400);
    // An empty list is allowed: it hides the section.
    expect((await updateSettings(db, admin, { faq: [] })).faq).toEqual([]);
  });

  it("validates the admin PATCH body", async () => {
    const cookie = `archly_session=${createSessionToken(admin.id, authSecret())}`;
    const patch = (body: unknown) =>
      adminRoute.PATCH(
        new Request("http://localhost/api/admin/settings", {
          method: "PATCH",
          headers: { "content-type": "application/json", cookie, host: "localhost", "x-forwarded-for": "10.9.0.1" },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ section: "settings" }) },
      );
    expect((await patch({ faq: [{ q: "Q", a: "A" }] })).status).toBe(200);
    expect((await patch({ faq: [{ q: "", a: "A" }] })).status).toBe(400);
    expect((await patch({ faq: Array.from({ length: 21 }, () => ({ q: "Q", a: "A" })) })).status).toBe(400);
  });
});

describe("landing pricing", () => {
  it("comes from the plans table and leaves out inactive plans", async () => {
    await listPlans(db);
    await updatePlan(db, admin, "pro", { priceMonthly: 1234, name: "Pro plus" });
    await updatePlan(db, admin, "team", { active: false });
    const plans = await pagePlans();
    expect(plans.map((p) => p.id)).toEqual(["free", "pro"]);
    expect(plans[1]).toMatchObject({ name: "Pro plus", priceMonthly: 1234 });
  });
});

describe("email templates", () => {
  it("fills placeholders and keeps unknown ones visible", () => {
    expect(renderTemplate("Hi {{name}}, {{ nope }}", { name: "Asha" })).toBe("Hi Asha, {{ nope }}");
    const preview = renderEmail("limitReached", {}, PREVIEW_VALUES);
    expect(preview.body).toContain("50 AI requests");
    expect(preview.body).not.toContain("{{");
  });

  it("uses an admin override, and null resets to the built-in text", async () => {
    await updateSettings(db, admin, { emails: { welcome: { subject: "Hello {{name}}", body: "Start: {{link}}" } } });
    let s = await getSettings(db, 0);
    expect(renderEmail("welcome", s.emails, { name: "Ana", link: "/x" }).subject).toBe("Hello Ana");
    expect(await status(updateSettings(db, admin, { emails: { welcome: { subject: " ", body: "b" } } }))).toBe(400);
    await updateSettings(db, admin, { emails: { welcome: null } });
    s = await getSettings(db, 0);
    expect(renderEmail("welcome", s.emails, {}).subject).toBe(DEFAULT_EMAILS.welcome.subject);
  });

  it("sends a once-only email at most once per key", async () => {
    const env = { NODE_ENV: "test" };
    expect(await sendTemplateEmailOnce(db, "limit:u1:2026-12", "limitReached", "a@example.com", {}, env)).toBe(true);
    expect(await sendTemplateEmailOnce(db, "limit:u1:2026-12", "limitReached", "a@example.com", {}, env)).toBe(false);
  });
});
