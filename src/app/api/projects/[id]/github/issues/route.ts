import { z } from "zod";
import { plannedIssues } from "@/core/export/issues";
import { authed, route } from "@/server/api";
import { createIssues, REPO_RE } from "@/server/github";
import { enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { assertProjectFeature } from "@/server/billing/service";
import { assertFlag } from "@/server/admin/settings";
import { ownedProject, projectSpec } from "@/server/projects/service";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/projects/:id/github/issues — create the blueprint's build plan as
 * GitHub issues (one per feature, MVP first, plus a setup issue). The token is
 * used for this request only: never stored, never logged.
 */

export const maxDuration = 60;

const perMinute = createRateLimiter({ limit: 3, windowMs: 60_000 });
const perDay = createRateLimiter({ limit: 20, windowMs: 24 * 60 * 60_000 });

const bodySchema = z.strictObject({
  token: z
    .string()
    .trim()
    .min(20, "That doesn't look like a GitHub token.")
    .max(255)
    .regex(/^[A-Za-z0-9_]+$/, "That doesn't look like a GitHub token."),
  repo: z.string().trim().regex(REPO_RE, "Repository must look like owner/name."),
  scope: z.enum(["mvp", "all"]).default("mvp"),
});

export const POST = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  enforceRateLimit(perMinute, user.id, "GitHub requests");
  enforceRateLimit(perDay, user.id, "GitHub requests");
  const body = await readJson(req, bodySchema, 4_000);
  const project = await ownedProject(db, user.id, id);
  await assertFlag(db, "github");
  await assertProjectFeature(db, project, "githubIssues");
  const all = plannedIssues(projectSpec(project));
  const issues = (body.scope === "mvp" ? all.filter((i) => !i.labels.includes("later")) : all).slice(0, 50);
  if (issues.length === 0) throw new HttpError(400, "Add features in Requirements first: there is nothing to plan yet.");
  const result = await createIssues({ token: body.token, repo: body.repo, issues });
  return json(result, { status: 201 });
});
