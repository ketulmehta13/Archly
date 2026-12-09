import { describe, expect, it } from "vitest";
import { buildTemplate } from "@/core/templates";
import { sequentialIds } from "@/core/schema/ids";
import { emptySchema } from "@/core/schema/types";
import { DARK_THEME, escapeXml, renderErdSvg } from "@/lib/erd-svg";
import { starterSchema } from "@/lib/starter";
import { apply, expectOk } from "../helpers";

describe("renderErdSvg", () => {
  it("renders every table, column, enum and relation into a standalone SVG", () => {
    const schema = starterSchema();
    const { svg, width, height } = renderErdSvg(schema, {}, { title: "Shop" });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain(`viewBox="0 0 ${width} ${height}"`);
    for (const t of schema.tables) {
      expect(svg).toContain(`>${t.name}</text>`);
      for (const c of t.columns) expect(svg).toContain(`>${c.name}</text>`);
    }
    for (const e of schema.enums) expect(svg).toContain(`>${e.name}</text>`);
    expect(svg.match(/<path d="M [\d.-]+ [\d.-]+ C/g)).toHaveLength(schema.relations.length);
    expect(svg).toContain(">PK</text>");
    expect(svg).toContain(">FK</text>");
    expect(svg).toContain(">Shop</text>");
  });

  it("escapes names so a schema can't inject markup", () => {
    const s = expectOk(
      apply(emptySchema("postgres"), [{ op: "addTable", name: "t", columns: [{ name: "id", type: { kind: "int" } }] }]),
    );
    const { svg } = renderErdSvg(s, {}, { title: `<script>alert("x")</script>` });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(escapeXml(`a&b'c`)).toBe("a&amp;b&apos;c");
  });

  it("fits the canvas to the saved positions", () => {
    const schema = starterSchema();
    const positions = Object.fromEntries(schema.tables.map((t, i) => [t.id, { x: i * 400 - 1000, y: 50 }]));
    for (const e of schema.enums) positions[e.id] = { x: 0, y: 900 };
    const { width, height } = renderErdSvg(schema, positions);
    expect(width).toBeGreaterThan(schema.tables.length * 300);
    expect(height).toBeGreaterThan(900);
  });

  it("keeps relation lines inside the image when tables are stacked", () => {
    const schema = starterSchema();
    const positions = Object.fromEntries(
      [...schema.tables, ...schema.enums].map((n, i) => [n.id, { x: 0, y: i * 400 }]),
    );
    const { svg, width } = renderErdSvg(schema, positions);
    const xs = [...svg.matchAll(/<path d="M ([\d.-]+) [\d.-]+ C ([\d.-]+) [\d.-]+, ([\d.-]+) [\d.-]+, ([\d.-]+)/g)].flatMap((m) =>
      m.slice(1, 5).map(Number),
    );
    expect(xs.length).toBeGreaterThan(0);
    for (const x of xs) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(width);
    }
  });

  it("handles self-references, themes and an empty schema", () => {
    const blog = buildTemplate("blog", "postgres", { newId: sequentialIds() });
    const { svg } = renderErdSvg(blog, {}, { theme: DARK_THEME });
    expect(svg).toContain(DARK_THEME.background);
    expect(renderErdSvg(emptySchema("mysql"), {}).svg).toContain("</svg>");
  });
});
