import { describe, expect, it } from "vitest";
import { issuesCsv, plannedIssues } from "@/core/export/issues";
import { specDocument, toHtml, toMarkdown } from "@/core/export/spec-doc";
import { packageName, starterFiles } from "@/core/export/starter";
import { crc32, createZip } from "@/core/export/zip";
import { applySpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { sequentialIds } from "@/core/schema/ids";
import { specHealth } from "@/core/spec/consistency";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { build } from "../helpers";

function apply(spec: Spec, ops: SpecOp[]): Spec {
  const r = applySpecOps(spec, ops, { newId: sequentialIds(900) });
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.code}: ${e.message}`).join("; "));
  return r.spec;
}

const shop = () =>
  apply(
    joinSpec(
      build([
        {
          op: "addTable",
          name: "orders",
          columns: [
            { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
            { name: "note", type: { kind: "text" } },
          ],
          primaryKey: ["id"],
        },
      ]),
      emptyExtras(),
    ),
    [
      { op: "setAppInfo", appName: "Shop <Pro>", pitch: "Sell | things." },
      { op: "addRole", name: "Customer" },
      { op: "addFeature", name: "Checkout", priority: "mvp" },
      { op: "addFeature", name: "Wishlist", priority: "later" },
      { op: "addStory", role: "Customer", want: "to pay by card", feature: "Checkout" },
      { op: "tagTable", table: "orders", features: ["Checkout"] },
      { op: "generateCrud", table: "orders" },
      { op: "generatePages", from: "endpoints" },
    ],
  );

describe("zip writer", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("writes local headers, a central directory and the end record", () => {
    const zip = createZip([
      { path: "a.txt", content: "hello" },
      { path: "dir/b.txt", content: "world" },
    ]);
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    const end = zip.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    const centralOffset = view.getUint32(end + 16, true);
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);
    expect(new TextDecoder().decode(zip.slice(30 + 5, 30 + 5 + 5))).toBe("hello");
  });

  it("refuses duplicate paths", () => {
    expect(() =>
      createZip([
        { path: "a", content: "" },
        { path: "a", content: "" },
      ]),
    ).toThrow(/duplicate/);
  });
});

describe("spec document", () => {
  it("covers every module in Markdown", () => {
    const spec = shop();
    const md = toMarkdown(specDocument(spec, { name: "Shop", health: specHealth(spec), date: "2026-01-01" }));
    for (const heading of ["## Overview", "## Requirements", "## Database", "## Backend", "## Frontend", "## Design"]) expect(md).toContain(heading);
    expect(md).toContain("# Shop <Pro>");
    expect(md).toContain("`GET /api/orders`");
    expect(md).toContain("As a Customer, I want to pay by card (Checkout)");
  });

  it("escapes HTML in the printable version", () => {
    const html = toHtml(specDocument(shop(), { name: "Shop" }));
    expect(html).toContain("<title>Shop &lt;Pro&gt; · Blueprint</title>");
    expect(html).not.toContain("<Pro>");
    expect(html).toContain("<code>orders</code>");
  });
});

describe("starter project", () => {
  it("has the project files, a page per page and a route per API path", () => {
    const files = starterFiles(shop(), { name: "Shop" });
    const paths = files.map((f) => f.path);
    const root = `${packageName("Shop <Pro>")}/`;
    expect(root).toBe("shop-pro/");
    for (const p of ["package.json", "tsconfig.json", "app/layout.tsx", "app/globals.css", "app/page.tsx", "lib/store.ts", "README.md", "openapi.json", "prisma/schema.prisma", "db/schema.sql", "docs/blueprint.md"])
      expect(paths).toContain(root + p);
    expect(paths).toContain(`${root}app/api/orders/route.ts`);
    expect(paths).toContain(`${root}app/api/orders/[id]/route.ts`);
    const pkg = JSON.parse(files.find((f) => f.path === `${root}package.json`)!.content as string) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["next", "react", "react-dom"]);
    const item = files.find((f) => f.path === `${root}app/api/orders/[id]/route.ts`)!.content as string;
    expect(item).toMatch(/export async function (GET|PATCH|PUT|DELETE)/);
    expect(item).toContain('export const dynamic = "force-dynamic"');
  });

  it("keeps one dynamic segment name per level and skips pages under /api", () => {
    const spec = apply(shop(), [
      { op: "addEndpoint", method: "GET", path: "/api/orders/:orderId/items", resource: "items" },
      { op: "addPage", name: "Order slug", route: "/orders/[slug]/edit" },
      { op: "addPage", name: "Api docs", route: "/api/docs" },
    ]);
    const paths = starterFiles(spec, { name: "Shop" }).map((f) => f.path);
    expect(paths).toContain("shop-pro/app/api/orders/[id]/items/route.ts");
    expect(paths).toContain("shop-pro/app/orders/[id]/edit/page.tsx");
    expect(paths.some((p) => p.includes("[orderId]") || p.includes("[slug]"))).toBe(false);
    expect(paths.some((p) => p.includes("app/api/docs"))).toBe(false);
  });
});

describe("GitHub issues", () => {
  it("plans a setup issue and one per feature, MVP first, with stories as criteria", () => {
    const issues = plannedIssues(shop());
    expect(issues.map((i) => i.title)).toEqual(["Set up the project", "Checkout", "Wishlist"]);
    expect(issues[1]!.labels).toContain("mvp");
    expect(issues[1]!.body).toContain("- [ ] As a Customer, I want to pay by card");
    expect(issues[1]!.body).toContain("`GET /api/orders`");
  });

  it("writes CSV with quoted multi-line bodies", () => {
    const csv = issuesCsv([{ title: 'Say "hi"', body: "a\nb", labels: ["x", "y"] }]);
    expect(csv).toBe('Title,Body,Labels\n"Say ""hi""","a\nb",x;y\n');
  });
});
