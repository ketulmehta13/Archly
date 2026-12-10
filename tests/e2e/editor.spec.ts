import { expect, test, type Page } from "@playwright/test";

/** The anonymous /try editor with the offline mock AI. */

const node = (page: Page, text: string) => page.locator(".react-flow__node", { hasText: text });

test("landing page leads to the editor", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("AI drafts your schema");
  await page.getByRole("link", { name: "Try the demo" }).click();
  // No account needed: the demo opens /try with the SaaS template loaded.
  await expect(node(page, "memberships")).toBeVisible();
  await expect(page).toHaveURL(/\/try$/);
});

test("drafts a change with AI, applies it and undoes it", async ({ page }) => {
  await page.goto("/try");
  await expect(node(page, "users")).not.toHaveCount(0);
  await expect(node(page, "avatar_url")).toHaveCount(0);

  await page.getByLabel("Describe a schema change").fill("Add phone and avatar_url to users");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/Mock draft/)).toBeVisible();

  // The draft is only a preview until approved: Undo has nothing to undo yet.
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await page
    .getByRole("button", { name: /^Apply/ })
    .first()
    .click();
  await expect(node(page, "avatar_url")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(node(page, "avatar_url")).toHaveCount(0);
});

test("lint tab flags issues and the Ask tab writes SQL", async ({ page }) => {
  await page.goto("/try");
  await page.getByRole("tab", { name: /Lint/ }).click();
  await expect(page.getByRole("tabpanel")).toContainText(/index|primary key|created_at/i);

  await page.getByRole("tab", { name: "Ask SQL" }).click();
  await page.getByLabel("Ask a question about the data").fill("How many orders does each user have?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText(/SELECT/).first()).toBeVisible();
});
