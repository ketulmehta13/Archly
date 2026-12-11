import { readableOn } from "./color";
import { borderColor, fontStack, googleFontsHref, SHADOW, SPACE_UNIT, typeScale } from "./codegen";
import type { ColorMode, Design } from "./schema";

/**
 * A self-contained HTML page that shows the design on a sample screen of the
 * user's app (header with the menu, hero, cards, a form, alerts and a table).
 * It runs in an iframe with an empty sandbox: no scripts, no same-origin
 * access. Text from the spec is escaped.
 */

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export interface PreviewContent {
  appName: string;
  pitch: string;
  menu: string[];
}

export function previewHtml(d: Design, mode: ColorMode, content: PreviewContent): string {
  const c = d.colors[mode];
  const s = typeScale(d);
  const u = SPACE_UNIT[d.density];
  const border = borderColor(c);
  const outlined = d.componentStyle === "outlined";
  const flat = d.componentStyle === "flat";
  const card = `background:${flat ? c.background : c.surface};border:1px solid ${outlined || flat ? border : "transparent"};border-radius:${d.radius}px;box-shadow:${flat ? "none" : SHADOW[d.shadow]};`;
  const name = esc(content.appName || "Your app");
  const pitch = esc(content.pitch || "A short line about what the app does and who it is for.");
  const menu = (content.menu.length ? content.menu : ["Home", "Explore", "Pricing"]).slice(0, 5).map(esc);

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="${googleFontsHref(d)}">
<style>
*{box-sizing:border-box;margin:0}
body{background:${c.background};color:${c.text};font-family:${fontStack(d.typography.body)};font-size:${s.base}px;line-height:1.55;padding:${u * 6}px}
h1,h2,h3{font-family:${fontStack(d.typography.heading)};line-height:1.2;font-weight:700}
h1{font-size:${s.h1}px}h2{font-size:${s.h3}px}h3{font-size:${s.h5}px}
.muted{color:${c.muted}}.small{font-size:${s.small}px}
nav{display:flex;align-items:center;gap:${u * 5}px;padding-bottom:${u * 4}px;margin-bottom:${u * 8}px;border-bottom:1px solid ${border}}
nav b{font-family:${fontStack(d.typography.heading)};font-size:${s.h5}px;margin-right:auto}
nav a{color:${c.muted};text-decoration:none}nav a:first-of-type{color:${c.primary};font-weight:600}
.btn{display:inline-block;padding:${u * 2.5}px ${u * 4.5}px;border-radius:${d.radius}px;font-weight:600;border:1px solid transparent}
.primary{background:${c.primary};color:${readableOn(c.primary)}}
.secondary{background:transparent;color:${c.text};border-color:${border}}
.row{display:flex;gap:${u * 3}px;flex-wrap:wrap;margin-top:${u * 5}px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:${u * 4}px;margin-top:${u * 10}px}
.card{${card}padding:${u * 5}px}
.card p{margin-top:${u * 2}px}
.tag{display:inline-block;margin-top:${u * 3}px;padding:2px ${u * 2}px;border-radius:999px;font-size:${s.small}px;font-weight:600}
form{${card}padding:${u * 5}px;margin-top:${u * 10}px;display:grid;gap:${u * 3}px;max-width:460px}
label{font-weight:600;font-size:${s.small}px}
input{font:inherit;color:${c.text};background:${c.background};border:1px solid ${border};border-radius:${d.radius}px;padding:${u * 2}px ${u * 3}px}
.alerts{display:grid;gap:${u * 2}px;margin-top:${u * 8}px;max-width:460px}
.alert{padding:${u * 2.5}px ${u * 4}px;border-radius:${d.radius}px;border-left:4px solid;background:${c.surface}}
table{width:100%;border-collapse:collapse;margin-top:${u * 10}px;${card}overflow:hidden}
th,td{text-align:left;padding:${u * 2.5}px ${u * 4}px;border-bottom:1px solid ${border}}th{font-size:${s.small}px;color:${c.muted}}
a.link{color:${c.primary}}
</style></head><body>
<nav><b>${name}</b>${menu.map((m) => `<a href="#">${m}</a>`).join("")}</nav>
<h1>${name}</h1>
<p class="muted" style="margin-top:${u * 3}px;max-width:560px">${pitch}</p>
<div class="row"><span class="btn primary">Get started</span><span class="btn secondary">Learn more</span></div>
<div class="grid">
<div class="card"><h3>Fast setup</h3><p class="muted">Cards use the surface colour, radius and shadow.</p><span class="tag" style="background:${c.success}22;color:${c.success}">Active</span></div>
<div class="card"><h3>Secure</h3><p class="muted">Body text and <a class="link" href="#">links</a> on cards.</p><span class="tag" style="background:${c.warning}22;color:${c.warning}">Pending</span></div>
<div class="card"><h3>Reports</h3><p class="muted">Accent: <b style="color:${c.accent}">highlights</b>.</p><span class="tag" style="background:${c.danger}22;color:${c.danger}">Overdue</span></div>
</div>
<form><h2>Sign in</h2><label>Email<br><input value="name@example.com" readonly></label><span class="btn primary" style="text-align:center">Continue</span><p class="small muted">Secondary text at the small size.</p></form>
<div class="alerts">
<div class="alert" style="border-color:${c.success}"><b style="color:${c.success}">Saved.</b> Your changes are live.</div>
<div class="alert" style="border-color:${c.warning}"><b style="color:${c.warning}">Heads up.</b> Your trial ends soon.</div>
<div class="alert" style="border-color:${c.danger}"><b style="color:${c.danger}">Error.</b> Something went wrong.</div>
</div>
<table><thead><tr><th>Name</th><th>Status</th><th>Updated</th></tr></thead>
<tbody><tr><td>First item</td><td style="color:${c.success}">Active</td><td class="muted">Today</td></tr><tr><td>Second item</td><td style="color:${c.warning}">Pending</td><td class="muted">Yesterday</td></tr></tbody></table>
</body></html>`;
}
