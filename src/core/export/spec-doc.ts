import { endpointLabel, STACK_LABEL, AUTH_LABEL } from "../modules/backend/schema";
import { MODULE_LABEL } from "../modules/common";
import { FRAMEWORK_LABEL } from "../modules/frontend/schema";
import { describeType } from "../schema/dialects";
import { DIALECT_LABEL } from "../schema/dialects";
import type { Health } from "../spec/consistency";
import type { Spec } from "../spec/types";

/**
 * The blueprint as one document: a small block model rendered to Markdown (the
 * download) and to standalone HTML (printed to PDF by the browser). Both come
 * from the same blocks, so they never disagree.
 */

export type Block =
  | { kind: "p"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "h3"; text: string };

export interface DocSection {
  title: string;
  blocks: Block[];
}

export interface SpecDocument {
  title: string;
  subtitle: string;
  sections: DocSection[];
}

const nameOf = <T extends { id: string; name: string }>(items: readonly T[], id: string | null | undefined) =>
  items.find((i) => i.id === id)?.name ?? "";

export function specDocument(spec: Spec, opts: { name: string; health?: Health; date?: string }): SpecDocument {
  const r = spec.requirements;
  const db = spec.database;
  const b = spec.backend;
  const f = spec.frontend;
  const d = spec.design;
  const sections: DocSection[] = [];

  const overview: Block[] = [];
  if (r.pitch) overview.push({ kind: "p", text: r.pitch });
  overview.push({
    kind: "list",
    items: [
      `${r.features.length} features (${r.features.filter((x) => x.priority === "mvp").length} in the MVP), ${r.roles.length} roles`,
      `${db.tables.length} tables, ${db.relations.length} relations (${DIALECT_LABEL[db.dialect]})`,
      `${b.endpoints.length} endpoints, ${b.jobs.length} background jobs (${STACK_LABEL[b.stack]})`,
      `${f.pages.length} pages (${FRAMEWORK_LABEL[f.framework]})`,
    ],
  });
  if (opts.health)
    overview.push({
      kind: "table",
      head: ["Module", "Score", "Open issues"],
      rows: [
        ["Overall", `${opts.health.score}/100 (${opts.health.label})`, String(opts.health.counts.error + opts.health.counts.warning)],
        ...opts.health.modules.map((m) => [MODULE_LABEL[m.module], `${m.score}/100`, String(m.issues)]),
      ],
    });
  sections.push({ title: "Overview", blocks: overview });

  const req: Block[] = [];
  if (r.features.length)
    req.push(
      { kind: "h3", text: "Features" },
      {
        kind: "table",
        head: ["Feature", "Priority", "Size", "Description"],
        rows: r.features.map((x) => [x.name, x.priority === "mvp" ? "MVP" : "Later", x.complexity, x.description]),
      },
    );
  if (r.roles.length)
    req.push({ kind: "h3", text: "Roles" }, { kind: "list", items: r.roles.map((x) => (x.description ? `**${x.name}**: ${x.description}` : `**${x.name}**`)) });
  if (r.stories.length)
    req.push(
      { kind: "h3", text: "User stories" },
      {
        kind: "list",
        items: r.stories.map((s) => {
          const feature = nameOf(r.features, s.featureId);
          return `As a ${nameOf(r.roles, s.roleId) || "user"}, I want ${s.want}${s.soThat ? ` so that ${s.soThat}` : ""}${feature ? ` (${feature})` : ""}`;
        }),
      },
    );
  if (r.notes.length)
    req.push({ kind: "h3", text: "Non-functional requirements" }, { kind: "list", items: r.notes.map((n) => `${n.category}: ${n.text}`) });
  sections.push({ title: "Requirements", blocks: req.length ? req : [{ kind: "p", text: "Not written yet." }] });

  const data: Block[] = [];
  for (const t of db.tables) {
    const tags = spec.tableTags[t.id];
    const features = tags?.features.map((id) => nameOf(r.features, id)).filter(Boolean) ?? [];
    data.push({ kind: "h3", text: `\`${t.name}\`${features.length ? ` · ${features.join(", ")}` : ""}` });
    data.push({
      kind: "table",
      head: ["Column", "Type", "Constraints"],
      rows: t.columns.map((c) => [
        `\`${c.name}\``,
        describeType(c.type, db.enums),
        [t.primaryKey.includes(c.id) && "primary key", !c.nullable && "not null", c.unique && "unique"].filter(Boolean).join(", "),
      ]),
    });
  }
  if (db.relations.length)
    data.push(
      { kind: "h3", text: "Relations" },
      {
        kind: "list",
        items: db.relations.map((rel) => {
          const from = db.tables.find((t) => t.id === rel.from.tableId);
          const to = db.tables.find((t) => t.id === rel.to.tableId);
          return `\`${from?.name ?? "?"}\` → \`${to?.name ?? "?"}\` (${rel.name})`;
        }),
      },
    );
  sections.push({ title: "Database", blocks: data.length ? data : [{ kind: "p", text: "No tables yet." }] });

  const api: Block[] = [
    {
      kind: "list",
      items: [
        `Stack: ${STACK_LABEL[b.stack]}`,
        `Auth: ${AUTH_LABEL[b.auth.strategy]}${b.auth.strategy === "oauth" && b.auth.providers.length ? ` (${b.auth.providers.join(", ")})` : ""}`,
      ],
    },
  ];
  if (b.endpoints.length)
    api.push(
      { kind: "h3", text: "Endpoints" },
      {
        kind: "table",
        head: ["Endpoint", "Summary", "Access"],
        rows: b.endpoints.map((e) => [
          `\`${endpointLabel(e)}\``,
          e.summary,
          !e.authRequired ? "public" : e.roles.length ? e.roles.map((id) => nameOf(r.roles, id)).join(", ") : "signed in",
        ]),
      },
    );
  if (b.jobs.length)
    api.push({ kind: "h3", text: "Background jobs" }, { kind: "list", items: b.jobs.map((j) => `**${j.name}** (${j.trigger}${j.schedule ? `: ${j.schedule}` : ""}) ${j.description}`.trim()) });
  if (b.envVars.length)
    api.push({ kind: "h3", text: "Environment variables" }, { kind: "list", items: b.envVars.map((v) => `\`${v.name}\`${v.secret ? " (secret)" : ""}${v.description ? `: ${v.description}` : ""}`) });
  sections.push({ title: "Backend", blocks: api });

  const ui: Block[] = [];
  if (f.pages.length)
    ui.push({
      kind: "table",
      head: ["Page", "Route", "Roles", "Purpose"],
      rows: f.pages.map((p) => [p.name, `\`${p.route}\``, p.roles.map((id) => nameOf(r.roles, id)).join(", ") || "public", p.purpose]),
    });
  const menu = f.navigation.menu.map((id) => nameOf(f.pages, id)).filter(Boolean);
  if (menu.length) ui.push({ kind: "p", text: `Main menu: ${menu.join(" · ")}` });
  sections.push({ title: "Frontend", blocks: ui.length ? ui : [{ kind: "p", text: "No pages yet." }] });

  sections.push({
    title: "Design",
    blocks: [
      {
        kind: "list",
        items: [
          `Typography: ${d.typography.heading} / ${d.typography.body}`,
          `Radius ${d.radius}px · ${d.density} density · ${d.shadow} shadows`,
        ],
      },
      {
        kind: "table",
        head: ["Token", "Light", "Dark"],
        rows: (Object.keys(d.colors.light) as (keyof typeof d.colors.light)[]).map((k) => [k, d.colors.light[k], d.colors.dark[k]]),
      },
    ],
  });

  if (opts.health && opts.health.issues.length)
    sections.push({
      title: "Open issues",
      blocks: [
        {
          kind: "list",
          items: opts.health.issues
            .filter((i) => i.severity !== "info")
            .slice(0, 50)
            .map((i) => `[${MODULE_LABEL[i.module]}] ${i.title}: ${i.message}`),
        },
      ],
    });

  return {
    title: r.appName || opts.name,
    subtitle: `Blueprint generated by Archly${opts.date ? ` on ${opts.date}` : ""}`,
    sections,
  };
}

// --- Markdown ----------------------------------------------------------------

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ");

export function toMarkdown(doc: SpecDocument): string {
  const out = [`# ${doc.title}`, "", `_${doc.subtitle}_`, ""];
  for (const s of doc.sections) {
    out.push(`## ${s.title}`, "");
    for (const b of s.blocks) {
      if (b.kind === "p") out.push(b.text, "");
      else if (b.kind === "h3") out.push(`### ${b.text}`, "");
      else if (b.kind === "list") out.push(...b.items.map((i) => `- ${i}`), "");
      else
        out.push(
          `| ${b.head.map(cell).join(" | ")} |`,
          `| ${b.head.map(() => "---").join(" | ")} |`,
          ...b.rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
          "",
        );
    }
  }
  return out.join("\n");
}

// --- HTML (print to PDF) -------------------------------------------------------

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Escaped text with the Markdown subset used above: `code` and **bold**. */
const inline = (s: string) =>
  escapeHtml(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

export function toHtml(doc: SpecDocument): string {
  const body = doc.sections
    .map((s) => {
      const blocks = s.blocks
        .map((b) => {
          if (b.kind === "p") return `<p>${inline(b.text)}</p>`;
          if (b.kind === "h3") return `<h3>${inline(b.text)}</h3>`;
          if (b.kind === "list") return `<ul>${b.items.map((i) => `<li>${inline(i)}</li>`).join("")}</ul>`;
          return `<table><thead><tr>${b.head.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead><tbody>${b.rows
            .map((row) => `<tr>${row.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`;
        })
        .join("\n");
      return `<section><h2>${inline(s.title)}</h2>\n${blocks}</section>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(doc.title)} · Blueprint</title>
<style>
  @page { margin: 18mm; }
  body { font: 13px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #0f172a; max-width: 820px; margin: 32px auto; padding: 0 24px; }
  h1 { font-size: 24px; margin: 0; letter-spacing: -0.01em; }
  .sub { color: #64748b; margin: 4px 0 24px; }
  h2 { font-size: 16px; margin: 28px 0 8px; padding-bottom: 6px; border-bottom: 1px solid #e2e8f0; break-after: avoid; }
  h3 { font-size: 13px; margin: 16px 0 6px; break-after: avoid; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0 12px; font-size: 12px; }
  th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  th { color: #64748b; font-weight: 600; }
  tr { break-inside: avoid; }
  code { font: 11.5px ui-monospace, SFMono-Regular, Menlo, monospace; background: #f1f5f9; padding: 1px 4px; border-radius: 4px; }
  ul { padding-left: 18px; margin: 6px 0 12px; }
  li { margin: 2px 0; }
</style></head>
<body><h1>${escapeHtml(doc.title)}</h1><p class="sub">${escapeHtml(doc.subtitle)}</p>
${body}
</body></html>
`;
}
