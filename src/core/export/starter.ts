import { exportSchema } from "../codegen";
import { openApiJson } from "../modules/backend/openapi";
import type { Endpoint } from "../modules/backend/schema";
import { cssVariables, googleFontsHref } from "../modules/design/codegen";
import { pageComponent } from "../modules/frontend/codegen";
import type { Page } from "../modules/frontend/schema";
import type { Health } from "../spec/consistency";
import type { Spec } from "../spec/types";
import { specDocument, toMarkdown } from "./spec-doc";
import type { ZipEntry } from "./zip";

/**
 * A starter project generated from the blueprint: a Next.js App Router app
 * with a page per Frontend page, a route handler per Backend endpoint (backed
 * by an in-memory store, so it runs with no database), the Design theme as CSS
 * variables, and the database schema, OpenAPI document and blueprint beside it.
 * Only next, react and TypeScript are needed: it installs and builds as-is.
 */

const VERSIONS = {
  next: "^16.5.1",
  react: "^19.3.1",
  typescript: "^6.0.3",
  typesNode: "^26.6.11",
  typesReact: "^19.3.3",
  typesReactDom: "^19.3.0",
};

const str = (s: string) => JSON.stringify(s);

export const packageName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "archly-app";

/** A file-tree builder that keeps one dynamic segment name per level (Next.js refuses two). */
class RouteTree {
  private dynamic = new Map<string, string>();

  /** "/orders/[orderId]/items" → normalized segments, reusing an earlier dynamic name at the same level. */
  segments(route: string): string[] {
    const out: string[] = [];
    for (const raw of route.split("/").filter(Boolean)) {
      const parent = out.join("/");
      if (raw.startsWith("[")) {
        const known = this.dynamic.get(parent);
        if (known) out.push(known);
        else {
          this.dynamic.set(parent, raw);
          out.push(raw);
        }
      } else out.push(raw);
    }
    return out;
  }
}

/** Express-style "/orders/:id" → "/orders/[id]". */
const bracketParams = (path: string) => path.replace(/:([a-zA-Z_][a-zA-Z0-9_]*)/g, "[$1]");

const VALID_SEGMENT = /^(\[[a-zA-Z_][a-zA-Z0-9_]*\]|\[\.\.\.[a-zA-Z_][a-zA-Z0-9_]*\]|\([a-z0-9-]+\)|[a-zA-Z0-9._~-]+)$/;

function pageFile(page: Page, spec: Spec): string {
  const roles = page.roles.map((id) => spec.requirements.roles.find((r) => r.id === id)?.name).filter(Boolean) as string[];
  const data = page.data
    .map((d) => spec.backend.endpoints.find((e) => e.id === d.endpointId))
    .filter((e): e is Endpoint => Boolean(e))
    .map((e) => `${e.method} ${e.path}`);
  const components = page.components.map((c) => c.name);
  const list = (title: string, items: string[]) =>
    items.length
      ? [
          `      <section className="card">`,
          `        <h2>${title}</h2>`,
          `        <ul>`,
          ...items.map((i) => `          <li>{${str(i)}}</li>`),
          `        </ul>`,
          `      </section>`,
        ]
      : [];
  return [
    `export const metadata = { title: ${str(page.name)} };`,
    "",
    `export default function ${pageComponent(page.name)}() {`,
    "  return (",
    "    <>",
    `      <h1>{${str(page.name)}}</h1>`,
    page.purpose ? `      <p className="muted">{${str(page.purpose)}}</p>` : "",
    roles.length ? `      <p className="tag">{${str(`For: ${roles.join(", ")}`)}}</p>` : "",
    ...list("Data", data),
    ...list("Components", components),
    "    </>",
    "  );",
    "}",
    "",
  ]
    .filter((l) => l !== "")
    .join("\n")
    .concat("\n");
}

function homeFile(spec: Spec, appName: string): string {
  return [
    'import Link from "next/link";',
    'import { mainMenu } from "@/lib/navigation";',
    "",
    "export default function HomePage() {",
    "  return (",
    "    <>",
    `      <h1>{${str(appName)}}</h1>`,
    spec.requirements.pitch ? `      <p className="muted">{${str(spec.requirements.pitch)}}</p>` : "",
    '      <ul className="grid">',
    "        {mainMenu.map((item) => (",
    '          <li key={item.href} className="card">',
    "            <Link href={item.href}>{item.label}</Link>",
    "          </li>",
    "        ))}",
    "      </ul>",
    "    </>",
    "  );",
    "}",
    "",
  ]
    .filter((l) => l !== "")
    .join("\n")
    .concat("\n");
}

const STORE = `// In-memory data store so the API runs with no database. Replace it with your
// database client (see prisma/schema.prisma and db/schema.sql).

type Item = Record<string, unknown> & { id: string };

const tables = new Map<string, Map<string, Item>>();

const table = (name: string) => {
  let t = tables.get(name);
  if (!t) {
    t = new Map();
    tables.set(name, t);
  }
  return t;
};

export const listItems = (name: string): Item[] => [...table(name).values()];

export const getItem = (name: string, id: string): Item | undefined => table(name).get(id);

export function createItem(name: string, data: Record<string, unknown>): Item {
  const item: Item = { ...data, id: crypto.randomUUID() };
  table(name).set(item.id, item);
  return item;
}

export function updateItem(name: string, id: string, data: Record<string, unknown>): Item | undefined {
  const current = table(name).get(id);
  if (!current) return undefined;
  const next: Item = { ...current, ...data, id };
  table(name).set(id, next);
  return next;
}

export const removeItem = (name: string, id: string): boolean => table(name).delete(id);

/** The last path segment of the request: the item id for /resource/[id] routes. */
export const idFrom = (req: Request): string => new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const notFound = () => Response.json({ error: "Not found" }, { status: 404 });
`;

function routeFile(endpoints: Endpoint[], item: boolean): string {
  const resource = packageName(endpoints[0]!.resource);
  const methods = [...new Set(endpoints.map((e) => e.method))];
  const uses = new Set<string>();
  const body: string[] = [];
  for (const m of methods) {
    const summary = endpoints.find((e) => e.method === m)?.summary;
    if (summary) body.push(`/** ${summary.replace(/\*\//g, "* /")} */`);
    if (!item && m === "GET") {
      uses.add("listItems");
      body.push(`export async function GET() {`, `  return Response.json(listItems(${str(resource)}));`, `}`);
    } else if (!item) {
      uses.add("createItem").add("readBody");
      body.push(
        `export async function ${m}(req: Request) {`,
        `  return Response.json(createItem(${str(resource)}, await readBody(req)), { status: 201 });`,
        `}`,
      );
    } else if (m === "GET") {
      uses.add("getItem").add("idFrom").add("notFound");
      body.push(
        `export async function GET(req: Request) {`,
        `  const item = getItem(${str(resource)}, idFrom(req));`,
        `  return item ? Response.json(item) : notFound();`,
        `}`,
      );
    } else if (m === "DELETE") {
      uses.add("removeItem").add("idFrom").add("notFound");
      body.push(
        `export async function DELETE(req: Request) {`,
        `  return removeItem(${str(resource)}, idFrom(req)) ? new Response(null, { status: 204 }) : notFound();`,
        `}`,
      );
    } else {
      uses.add("updateItem").add("idFrom").add("readBody").add("notFound");
      body.push(
        `export async function ${m}(req: Request) {`,
        `  const item = updateItem(${str(resource)}, idFrom(req), await readBody(req));`,
        `  return item ? Response.json(item) : notFound();`,
        `}`,
      );
    }
    body.push("");
  }
  return [
    `import { ${[...uses].sort().join(", ")} } from "@/lib/store";`,
    "",
    'export const dynamic = "force-dynamic";',
    "",
    ...body,
  ].join("\n");
}

export interface StarterOptions {
  name: string;
  health?: Health;
  date?: string;
}

export function starterFiles(spec: Spec, opts: StarterOptions): ZipEntry[] {
  const appName = spec.requirements.appName || opts.name;
  const pkg = packageName(appName);
  const root = `${pkg}/`;
  const files: ZipEntry[] = [];
  const add = (path: string, content: string) => files.push({ path: root + path, content });
  const skipped: string[] = [];

  // Pages.
  const pages = new RouteTree();
  const seenPages = new Set<string>();
  let hasHome = false;
  const pageRoutes: { name: string; href: string }[] = [];
  for (const page of [...spec.frontend.pages].sort((a, b) => a.route.localeCompare(b.route))) {
    const segs = pages.segments(page.route);
    if (segs[0] === "api" || !segs.every((s) => VALID_SEGMENT.test(s))) {
      skipped.push(`${page.name} (${page.route})`);
      continue;
    }
    const key = segs.join("/");
    if (seenPages.has(key)) continue;
    seenPages.add(key);
    if (segs.length === 0) hasHome = true;
    add(`app/${key ? `${key}/` : ""}page.tsx`, pageFile(page, spec));
    pageRoutes.push({ name: page.name, href: `/${key}` });
  }
  if (!hasHome) add("app/page.tsx", homeFile(spec, appName));

  // Navigation: the main menu, with dynamic routes left out (they need an id).
  const menu = spec.frontend.navigation.menu
    .map((id) => spec.frontend.pages.find((p) => p.id === id))
    .filter((p): p is Page => Boolean(p))
    .map((p) => ({ label: p.name, href: `/${pages.segments(p.route).join("/")}` }))
    .filter((m) => !m.href.includes("[") && !m.href.startsWith("/api"));
  const fallbackMenu = pageRoutes.filter((r) => !r.href.includes("[")).slice(0, 6).map((r) => ({ label: r.name, href: r.href }));
  const nav = menu.length ? menu : fallbackMenu;
  add(
    "lib/navigation.ts",
    [
      "// Generated by Archly from the Frontend design.",
      "",
      "export const mainMenu: readonly { label: string; href: string }[] = [",
      ...nav.map((m) => `  { label: ${str(m.label)}, href: ${str(m.href)} },`),
      "];",
      "",
    ].join("\n"),
  );

  // API route handlers, grouped by path.
  const api = new RouteTree();
  const byPath = new Map<string, { endpoints: Endpoint[]; item: boolean }>();
  for (const e of spec.backend.endpoints) {
    const path = bracketParams(e.path).replace(/^\/api(?=\/|$)/, "");
    const segs = api.segments(path);
    if (!segs.every((s) => VALID_SEGMENT.test(s))) {
      skipped.push(`${e.method} ${e.path}`);
      continue;
    }
    const key = segs.join("/");
    const item = Boolean(segs.length && segs[segs.length - 1]!.startsWith("["));
    const entry = byPath.get(key) ?? { endpoints: [], item };
    entry.endpoints.push(e);
    byPath.set(key, entry);
  }
  if (byPath.size) add("lib/store.ts", STORE);
  for (const [key, { endpoints, item }] of [...byPath.entries()].sort(([a], [b]) => a.localeCompare(b)))
    add(`app/api/${key ? `${key}/` : ""}route.ts`, routeFile(endpoints, item));

  // Theme and layout.
  const css = cssVariables(spec.design)
    .split("\n")
    .filter((l) => !l.startsWith("@import"))
    .join("\n");
  add(
    "app/globals.css",
    `${css}
* { box-sizing: border-box; }
html { color-scheme: light dark; }
body {
  margin: 0;
  font-family: var(--font-body);
  font-size: var(--text-base);
  background: var(--color-background);
  color: var(--color-text);
}
h1, h2, h3 { font-family: var(--font-heading); line-height: 1.2; }
h1 { font-size: var(--text-h2); margin: 0 0 calc(var(--space) * 2); }
h2 { font-size: var(--text-h5); margin: 0 0 var(--space); }
a { color: var(--color-primary); }
.header { display: flex; align-items: center; gap: calc(var(--space) * 4); padding: calc(var(--space) * 3) calc(var(--space) * 6); border-bottom: 1px solid var(--color-border); background: var(--color-surface); }
.header nav { display: flex; gap: calc(var(--space) * 3); flex-wrap: wrap; }
.header a { color: var(--color-text); text-decoration: none; }
.brand { font-family: var(--font-heading); font-weight: 700; }
main { max-width: 960px; margin: 0 auto; padding: calc(var(--space) * 8) calc(var(--space) * 6); }
.muted { color: var(--color-muted); }
.tag { display: inline-block; padding: 2px 8px; border-radius: 999px; background: var(--color-surface); border: 1px solid var(--color-border); font-size: var(--text-small); }
.card { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius); box-shadow: var(--shadow); padding: calc(var(--space) * 4); margin: calc(var(--space) * 4) 0; list-style: none; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: calc(var(--space) * 3); padding: 0; }
.grid .card { margin: 0; }
`,
  );
  add(
    "app/layout.tsx",
    [
      'import type { Metadata } from "next";',
      'import Link from "next/link";',
      'import type { ReactNode } from "react";',
      'import { mainMenu } from "@/lib/navigation";',
      'import "./globals.css";',
      "",
      `export const metadata: Metadata = { title: { default: ${str(appName)}, template: ${str(`%s · ${appName}`)} } };`,
      "",
      "export default function RootLayout({ children }: { children: ReactNode }) {",
      "  return (",
      '    <html lang="en">',
      "      <head>",
      `        <link rel="stylesheet" href=${str(googleFontsHref(spec.design))} />`,
      "      </head>",
      "      <body>",
      '        <header className="header">',
      `          <Link href="/" className="brand">{${str(appName)}}</Link>`,
      "          <nav>",
      "            {mainMenu.map((item) => (",
      "              <Link key={item.href} href={item.href}>",
      "                {item.label}",
      "              </Link>",
      "            ))}",
      "          </nav>",
      "        </header>",
      "        <main>{children}</main>",
      "      </body>",
      "    </html>",
      "  );",
      "}",
      "",
    ].join("\n"),
  );

  // Project files.
  add(
    "package.json",
    `${JSON.stringify(
      {
        name: pkg,
        version: "0.1.0",
        private: true,
        scripts: { dev: "next dev", build: "next build", start: "next start" },
        dependencies: { next: VERSIONS.next, react: VERSIONS.react, "react-dom": VERSIONS.react },
        devDependencies: {
          "@types/node": VERSIONS.typesNode,
          "@types/react": VERSIONS.typesReact,
          "@types/react-dom": VERSIONS.typesReactDom,
          typescript: VERSIONS.typescript,
        },
      },
      null,
      2,
    )}\n`,
  );
  add(
    "tsconfig.json",
    `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          lib: ["dom", "dom.iterable", "es2023"],
          allowJs: false,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "react-jsx",
          incremental: true,
          plugins: [{ name: "next" }],
          paths: { "@/*": ["./*"] },
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
        exclude: ["node_modules"],
      },
      null,
      2,
    )}\n`,
  );
  add("next.config.mjs", "/** @type {import('next').NextConfig} */\nconst nextConfig = {};\n\nexport default nextConfig;\n");
  add(".gitignore", "node_modules/\n.next/\nnext-env.d.ts\n*.tsbuildinfo\n.env*\n!.env.example\n");
  add(
    ".env.example",
    `${(spec.backend.envVars.length ? spec.backend.envVars : [{ name: "DATABASE_URL", description: "Database connection string.", secret: true }])
      .map((v) => `${v.description ? `# ${v.description}\n` : ""}${v.name}=`)
      .join("\n")}\n`,
  );
  add("prisma/schema.prisma", exportSchema(spec.database, "prisma"));
  add("db/schema.sql", exportSchema(spec.database, "sql"));
  add("openapi.json", openApiJson(spec));
  add("docs/blueprint.md", toMarkdown(specDocument(spec, { name: appName, health: opts.health, date: opts.date })));

  const issues = opts.health ? opts.health.counts.error + opts.health.counts.warning : 0;
  add(
    "README.md",
    [
      `# ${appName}`,
      "",
      spec.requirements.pitch || "Generated from an Archly blueprint.",
      "",
      "## Run it",
      "",
      "```bash",
      "npm install",
      "npm run dev",
      "```",
      "",
      "Then open http://localhost:3000. `npm run build` makes a production build.",
      "",
      "## What's inside",
      "",
      `- \`app/\`: ${seenPages.size} page${seenPages.size === 1 ? "" : "s"} from the Frontend design, and the layout with the main menu.`,
      `- \`app/api/\`: ${byPath.size} route handler${byPath.size === 1 ? "" : "s"} for ${spec.backend.endpoints.length} endpoint${spec.backend.endpoints.length === 1 ? "" : "s"}, backed by an in-memory store (\`lib/store.ts\`).`,
      "- `app/globals.css`: the Design theme as CSS variables (light and dark).",
      `- \`prisma/schema.prisma\` and \`db/schema.sql\`: the database (${spec.database.tables.length} table${spec.database.tables.length === 1 ? "" : "s"}).`,
      "- `openapi.json`: the API contract.",
      "- `docs/blueprint.md`: the full blueprint (requirements, data, API, pages, design).",
      "",
      "## Next steps",
      "",
      "1. Copy `.env.example` to `.env.local` and fill it in.",
      "2. Replace `lib/store.ts` with your database client (e.g. `npx prisma generate` and Prisma Client).",
      "3. Add authentication and enforce the roles listed on each page and endpoint.",
      ...(issues ? ["", `The blueprint still had ${issues} open issue${issues === 1 ? "" : "s"} when this was exported: see \`docs/blueprint.md\`.`] : []),
      ...(skipped.length ? ["", "Left out (their routes are not valid file paths):", ...skipped.map((s) => `- ${s}`)] : []),
      "",
    ].join("\n"),
  );

  return files;
}
