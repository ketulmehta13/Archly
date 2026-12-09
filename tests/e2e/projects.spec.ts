import { expect, test } from "@playwright/test";

/** Accounts, server projects and share links (in-memory store, mock AI). */

test("register, create a project, persist an AI edit and share it", async ({ page, browser }) => {
  const email = `e2e-${Date.now()}@example.com`;

  await page.goto("/register");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/projects/);

  // The create form is open for a new account; otherwise it sits behind "New project".
  const newProject = page.getByRole("button", { name: "New project" });
  if (await newProject.isVisible()) await newProject.click();
  await page.locator("#new-name").fill("E2E Blog");
  await page.locator("#new-template").selectOption("blog");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/p\/prj_/);
  const node = (text: string) => page.locator(".react-flow__node", { hasText: text });
  await expect(node("post_tags")).toBeVisible();

  // An AI edit is saved to the server project.
  await page.getByLabel("Describe a schema change").fill("Add view_count to posts");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/Mock draft/)).toBeVisible();
  const saved = page.waitForResponse(
    (r) => /\/api\/projects\/prj_[^/]+\//.test(r.url()) && r.request().method() !== "GET" && r.ok(),
  );
  await page
    .getByRole("button", { name: /^Apply/ })
    .first()
    .click();
  await saved;
  await expect(node("view_count")).toHaveCount(1);
  await page.reload();
  await expect(node("view_count")).toHaveCount(1);

  // A view-only link works for a signed-out visitor.
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("button", { name: /New .can view. link/i }).click();
  const tokenText = await page
    .getByText(/^\/s\/[A-Za-z0-9_-]{32}$/)
    .first()
    .textContent();
  const visitor = await browser.newContext();
  const guest = await visitor.newPage();
  await guest.goto(tokenText!.trim());
  await expect(guest.getByRole("heading", { name: "E2E Blog" })).toBeVisible();
  await expect(guest.getByText("View only")).toBeVisible();
  await expect(guest.getByRole("img", { name: /Diagram of E2E Blog/ })).toContainText("view_count");
  await visitor.close();
});

test("protected pages redirect to sign-in", async ({ page }) => {
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/login/);
});
