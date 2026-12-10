/**
 * Captures the README screenshots and a demo video with Playwright.
 *
 *   npm run build
 *   DRAFTDB_STORE=memory MOCK_AI=1 AUTH_SECRET=capture-only-secret-0123456789abcdef npx next start -p 3100
 *   CAPTURE_URL=http://localhost:3100 npm run capture
 *
 * Writes docs/screenshots/*.png and docs/screenshots/demo.webm. Uses the
 * offline mock AI, so it needs no API key and the output is reproducible.
 * Make a GIF from the video with ffmpeg (see the README's Demo section).
 */
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";

const BASE = (process.env.CAPTURE_URL ?? "http://localhost:3100").replace(/\/$/, "");
const OUT = join(process.cwd(), "docs", "screenshots");
const VIDEO_TMP = join(OUT, ".video");
const SIZE = { width: 1440, height: 900 };

const pause = (page: Page, ms: number) => page.waitForTimeout(ms);
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) });
/** Waits for toasts to close so they do not cover the screenshot. */
const toastsGone = (page: Page) =>
  page.locator("[data-sonner-toast]").first().waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);
const node = (page: Page, text: string) => page.locator(".react-flow__node", { hasText: text });

async function ask(page: Page, request: string) {
  const box = page.getByLabel("Describe a schema change");
  await box.click();
  await box.pressSequentially(request, { delay: 25 });
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /^Apply/ }).first().waitFor();
  await pause(page, 900);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  rmSync(VIDEO_TMP, { recursive: true, force: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: SIZE,
    deviceScaleFactor: 1,
    colorScheme: "light",
    recordVideo: { dir: VIDEO_TMP, size: SIZE },
  });
  const page = await context.newPage();

  // 1. Landing page.
  await page.goto(`${BASE}/`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await pause(page, 800);
  await shot(page, "landing");

  // 2. The demo: /try with the SaaS template, no account.
  await page.getByRole("link", { name: "Try the demo" }).click();
  await node(page, "memberships").waitFor();
  await pause(page, 1200);
  await shot(page, "editor");

  // 3. An AI draft shown as a reviewable diff before anything changes.
  await ask(page, "Add phone and avatar_url to users");
  await toastsGone(page);
  await shot(page, "draft-review");
  await page.getByRole("button", { name: /^Apply/ }).first().click();
  await node(page, "avatar_url").waitFor();
  await pause(page, 800);

  // 4. A destructive change: the migration safety check flags it.
  await ask(page, "drop users.phone");
  await page.getByRole("button", { name: /^Apply/ }).first().click();
  await pause(page, 600);
  await page.getByRole("tab", { name: "Code" }).click();
  await page.getByRole("radio", { name: "Migration" }).click();
  await page.getByRole("region", { name: "Migration safety check" }).waitFor();
  await page.locator(".monaco-editor .view-lines", { hasText: "DROP COLUMN" }).waitFor({ timeout: 30_000 });
  await toastsGone(page);
  await pause(page, 800);
  await shot(page, "safety-check");

  // 5. Lint.
  await page.getByRole("tab", { name: /Lint/ }).click();
  await pause(page, 1000);
  await shot(page, "lint");

  await context.close(); // flushes the video
  await browser.close();

  const [video] = readdirSync(VIDEO_TMP).filter((f) => f.endsWith(".webm"));
  if (video) renameSync(join(VIDEO_TMP, video), join(OUT, "demo.webm"));
  rmSync(VIDEO_TMP, { recursive: true, force: true });
  process.stdout.write(`Wrote screenshots and demo.webm to ${OUT}\n`);
}

main().catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.stack : String(e)}\n`);
  process.exit(1);
});
