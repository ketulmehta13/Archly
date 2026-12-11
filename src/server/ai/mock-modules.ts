import { sameItemName } from "@/core/modules/common";
import type { ModuleId } from "@/core/modules/common";
import type { BackendOp } from "@/core/modules/backend/ops";
import type { CrudAction } from "@/core/modules/backend/schema";
import { requiredEnvVars } from "@/core/modules/backend/validate";
import type { RequirementsOp } from "@/core/modules/requirements/ops";
import type { FrontendOp } from "@/core/modules/frontend/ops";
import { generatedPages } from "@/core/modules/frontend/generate";
import type { DesignOp } from "@/core/modules/design/ops";
import { FONTS } from "@/core/modules/design/schema";
import { junctionInfo } from "@/core/schema/cardinality";
import { sameName, singularize } from "@/core/schema/naming";
import type { Complexity, Priority } from "@/core/modules/requirements/schema";
import type { SpecOp } from "@/core/ops/spec";
import type { Spec } from "@/core/spec/types";

/**
 * Offline, deterministic module agents for MOCK_AI=1 (and the fallback when
 * the AI budget is used up). Each understands a few phrasings and emits real
 * ops that go through the same validation as a model's output.
 */

export interface MockDraft {
  reply: string;
  ops: SpecOp[];
}

type MockFeature = [name: string, description: string, priority: Priority, complexity: Complexity];
type MockStory = [role: string, want: string, soThat: string, feature: string];

interface Domain {
  match: RegExp;
  appName: string;
  pitch: string;
  features: MockFeature[];
  roles: [string, string][];
  stories: MockStory[];
}

const DOMAINS: Domain[] = [
  {
    match: /\b(shop|store|e-?commerce|marketplace|sell|products?)\b/,
    appName: "Shopfront",
    pitch: "An online store where customers browse products and order in a few clicks.",
    features: [
      ["Product Catalog", "Browse and search products with photos, prices and stock.", "mvp", "medium"],
      ["Shopping Cart", "Add, update and remove products before checkout.", "mvp", "small"],
      ["Checkout", "Pay for an order and get a confirmation.", "mvp", "large"],
      ["Order History", "See past orders and their status.", "mvp", "small"],
      ["Product Reviews", "Rate and review purchased products.", "later", "medium"],
    ],
    roles: [
      ["Customer", "Buys products."],
      ["Admin", "Manages products and orders."],
    ],
    stories: [
      ["Customer", "search the catalog", "I find what I need quickly", "Product Catalog"],
      ["Customer", "add products to my cart", "I can buy several at once", "Shopping Cart"],
      ["Customer", "pay for my order", "it gets shipped", "Checkout"],
      ["Customer", "see my past orders", "I can track deliveries", "Order History"],
      ["Admin", "add and edit products", "the catalog stays up to date", "Product Catalog"],
    ],
  },
  {
    match: /\b(blog|posts?|articles?|publish|cms)\b/,
    appName: "Inkwell",
    pitch: "A clean blog where authors publish posts and readers discuss them.",
    features: [
      ["Posts", "Write, edit and publish posts with a rich editor.", "mvp", "medium"],
      ["Comments", "Readers comment on posts.", "mvp", "small"],
      ["Tags", "Group posts by topic.", "mvp", "small"],
      ["Author Profiles", "Public page per author.", "later", "small"],
      ["Newsletter", "Email new posts to subscribers.", "later", "medium"],
    ],
    roles: [
      ["Reader", "Reads and comments."],
      ["Author", "Writes posts."],
      ["Admin", "Moderates content."],
    ],
    stories: [
      ["Author", "publish a post", "readers can find it", "Posts"],
      ["Reader", "comment on a post", "I can join the discussion", "Comments"],
      ["Reader", "browse posts by tag", "I read what interests me", "Tags"],
      ["Admin", "remove abusive comments", "the blog stays friendly", "Comments"],
    ],
  },
  {
    match: /\b(book|booking|appointments?|reservations?|schedul\w*|salon|clinic|studio)\b/,
    appName: "Slotly",
    pitch: "Book appointments online and let the business manage its calendar.",
    features: [
      ["Service Catalog", "List of services with duration and price.", "mvp", "small"],
      ["Availability Calendar", "Open slots per staff member.", "mvp", "medium"],
      ["Booking", "Reserve, reschedule and cancel an appointment.", "mvp", "medium"],
      ["Reminders", "Email reminders before an appointment.", "mvp", "small"],
      ["Online Payments", "Pay a deposit when booking.", "later", "large"],
    ],
    roles: [
      ["Client", "Books appointments."],
      ["Staff", "Works the appointments."],
      ["Admin", "Manages services and staff."],
    ],
    stories: [
      ["Client", "book a free slot", "I get the time I want", "Booking"],
      ["Client", "get a reminder", "I do not miss my appointment", "Reminders"],
      ["Staff", "see my schedule for the day", "I can prepare", "Availability Calendar"],
      ["Admin", "add a service", "clients can book it", "Service Catalog"],
    ],
  },
  {
    match: /\b(tasks?|todo|to-do|projects? management|kanban|issues?|tickets?)\b/,
    appName: "Taskline",
    pitch: "Plan projects and track tasks with your team.",
    features: [
      ["Projects", "Group work into projects.", "mvp", "small"],
      ["Tasks", "Create, assign and complete tasks with due dates.", "mvp", "medium"],
      ["Board View", "Drag tasks between status columns.", "mvp", "medium"],
      ["Comments", "Discuss a task.", "mvp", "small"],
      ["Notifications", "Get notified about assigned tasks.", "later", "medium"],
    ],
    roles: [
      ["Member", "Works on tasks."],
      ["Admin", "Manages the workspace and members."],
    ],
    stories: [
      ["Member", "create a task and assign it", "work is clear", "Tasks"],
      ["Member", "move a task to done", "the team sees progress", "Board View"],
      ["Member", "comment on a task", "we can discuss details", "Comments"],
      ["Admin", "create a project", "work is organised", "Projects"],
    ],
  },
  {
    match: /\b(courses?|lms|learn\w*|school|students?|lessons?|quiz\w*)\b/,
    appName: "Learnpath",
    pitch: "Online courses with lessons, quizzes and progress tracking.",
    features: [
      ["Courses", "Courses made of ordered lessons.", "mvp", "medium"],
      ["Enrollment", "Students enroll in courses.", "mvp", "small"],
      ["Progress Tracking", "Mark lessons complete and see progress.", "mvp", "small"],
      ["Quizzes", "Multiple-choice quizzes per lesson.", "later", "medium"],
      ["Certificates", "Certificate when a course is completed.", "later", "small"],
    ],
    roles: [
      ["Student", "Takes courses."],
      ["Instructor", "Creates courses."],
    ],
    stories: [
      ["Student", "enroll in a course", "I can start learning", "Enrollment"],
      ["Student", "see my progress", "I know what is left", "Progress Tracking"],
      ["Instructor", "publish a course", "students can enroll", "Courses"],
    ],
  },
];

const GENERIC: Domain = {
  match: /./,
  appName: "",
  pitch: "",
  features: [
    ["User Accounts", "Sign up, log in and manage a profile.", "mvp", "small"],
    ["Dashboard", "Overview of the user's data and recent activity.", "mvp", "medium"],
    ["Settings", "Preferences and account settings.", "mvp", "small"],
    ["Notifications", "Email and in-app notifications.", "later", "medium"],
  ],
  roles: [
    ["User", "Uses the app."],
    ["Admin", "Manages users and content."],
  ],
  stories: [
    ["User", "create an account", "my data is saved", "User Accounts"],
    ["User", "see an overview of my data", "I know what needs attention", "Dashboard"],
    ["Admin", "manage users", "I can help people and block abuse", "User Accounts"],
  ],
};

const title = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

/** "called Foo" / "named Foo" / "app name: Foo". */
function explicitName(request: string): string | null {
  const m = /\b(?:called|named|name it|app name:?|rename (?:the )?app to)\s+["']?([a-z0-9][\w\- ]{0,40}?)["']?(?:[,.]|$|\s+(?:for|that|with|where)\b)/i.exec(
    request,
  );
  return m ? title(m[1]!) : null;
}

function describeApp(spec: Spec, request: string): MockDraft {
  const r = spec.requirements;
  const lower = request.toLowerCase();
  const domain = DOMAINS.find((d) => d.match.test(lower)) ?? GENERIC;
  const ops: RequirementsOp[] = [];
  const name = explicitName(request) ?? (r.appName || domain.appName || "My App");
  const pitch = r.pitch || domain.pitch || request.trim().replace(/\s+/g, " ").slice(0, 300);
  if (name !== r.appName || pitch !== r.pitch) ops.push({ op: "setAppInfo", appName: name, pitch });

  const hasFeature = (n: string) => r.features.some((f) => sameItemName(f.name, n));
  const hasRole = (n: string) => r.roles.some((x) => sameItemName(x.name, n));
  for (const [fname, description, priority, complexity] of domain.features)
    if (!hasFeature(fname)) ops.push({ op: "addFeature", name: fname, description, priority, complexity });
  for (const [rname, description] of domain.roles)
    if (!hasRole(rname)) ops.push({ op: "addRole", name: rname, description });
  for (const [role, want, soThat, feature] of domain.stories) {
    const roleId = r.roles.find((x) => sameItemName(x.name, role))?.id;
    if (roleId && r.stories.some((s) => s.roleId === roleId && sameItemName(s.want, want))) continue;
    ops.push({ op: "addStory", role, want, soThat, feature });
  }
  if (!r.notes.some((n) => n.category === "security"))
    ops.push({ op: "addNote", category: "security", text: "Passwords are hashed; every request checks the user's role." });

  const added = ops.filter((o) => o.op === "addFeature").length;
  return {
    reply: ops.length
      ? `Mock draft: ${name}, with ${added} new feature${added === 1 ? "" : "s"}, roles and user stories. Set an API key for drafts tailored to your idea.`
      : "Mock draft: the requirements already cover this.",
    ops,
  };
}

const LIST = /\s*(?:,|\band\b|&)\s*/;

function requirementsDraft(spec: Spec, request: string): MockDraft {
  const r = spec.requirements;
  const text = request.trim();
  const lower = text.toLowerCase();
  const ops: RequirementsOp[] = [];
  let m: RegExpExecArray | null;

  if ((m = /^(?:add|create)\s+(?:an?\s+)?(?:later\s+)?features?\s+(.+)$/i.exec(text))) {
    const later = /\blater\b/i.test(text);
    for (const n of m[1]!.replace(/\s*\((?:later|mvp)\)/gi, "").split(LIST).filter(Boolean))
      if (!r.features.some((f) => sameItemName(f.name, n)))
        ops.push({ op: "addFeature", name: title(n), priority: later ? "later" : "mvp" });
  } else if ((m = /^(?:add|create)\s+(?:an?\s+)?roles?\s+(.+)$/i.exec(text))) {
    for (const n of m[1]!.split(LIST).filter(Boolean))
      if (!r.roles.some((x) => sameItemName(x.name, n))) ops.push({ op: "addRole", name: title(n) });
  } else if ((m = /^(?:remove|delete|drop)\s+(?:the\s+)?feature\s+(.+)$/i.exec(text))) {
    ops.push({ op: "removeFeature", feature: m[1]!.trim() });
  } else if ((m = /^(?:remove|delete|drop)\s+(?:the\s+)?role\s+(.+)$/i.exec(text))) {
    ops.push({ op: "removeRole", role: m[1]!.trim() });
  } else if ((m = /^(?:mark|move|set)\s+(.+?)\s+(?:as|to)\s+(later|mvp)$/i.exec(text))) {
    ops.push({ op: "updateFeature", feature: m[1]!.trim(), priority: m[2]!.toLowerCase() as Priority });
  } else if ((m = /^rename (?:the )?app to\s+(.+)$/i.exec(text))) {
    ops.push({ op: "setAppInfo", appName: title(m[1]!.replace(/["'.]/g, "")) });
  } else if (/\b(stories|story)\b/.test(lower) && r.roles.length) {
    const role = r.roles[0]!;
    for (const f of r.features)
      if (!r.stories.some((s) => s.featureId === f.id))
        ops.push({ op: "addStory", role: role.name, want: `use ${f.name.toLowerCase()}`, feature: f.name });
  } else {
    return describeApp(spec, request);
  }

  return {
    reply: ops.length ? `Mock draft: ${ops.length} change${ops.length === 1 ? "" : "s"} to the requirements.` : "Mock draft: nothing to change.",
    ops,
  };
}

/** Table named by a word, tolerant of singular/plural and case. */
function tableNamed(spec: Spec, word: string): string | undefined {
  const w = word.trim().toLowerCase().replace(/\s+/g, "_");
  return spec.database.tables.find((t) => sameName(t.name, w) || sameName(singularize(t.name), singularize(w)))?.name;
}

const roleNamed = (spec: Spec, word: string) =>
  spec.requirements.roles.find((r) => sameItemName(r.name, word) || sameItemName(r.name, singularize(word)))?.name;

const ACTION_WORDS: Record<string, CrudAction> = {
  create: "create",
  add: "create",
  read: "read",
  view: "read",
  see: "read",
  list: "read",
  update: "update",
  edit: "update",
  change: "update",
  delete: "delete",
  remove: "delete",
};

function backendDraft(spec: Spec, request: string): MockDraft {
  const b = spec.backend;
  const text = request.trim();
  const lower = text.toLowerCase();
  const ops: BackendOp[] = [];
  let m: RegExpExecArray | null;
  const entityTables = spec.database.tables.filter((t) => !junctionInfo(spec.database, t));

  if ((m = /\b(?:use|switch to)\s+(jwt|session|oauth)\b(?:.*?\b(google|github|microsoft|apple|facebook)\b)?/i.exec(lower))) {
    const strategy = m[1] as "jwt" | "session" | "oauth";
    ops.push(strategy === "oauth" ? { op: "setAuth", strategy, providers: [(m[2] ?? "google") as "google"] } : { op: "setAuth", strategy });
  } else if ((m = /\b(?:use|switch to)\s+(next\.?js|express|nest\.?js|django)\b/i.exec(lower))) {
    const stack = m[1]!.replace(/\./g, "").toLowerCase() as "nextjs";
    ops.push({ op: "setStack", stack });
  } else if ((m = /^only\s+(\w+?)s?\s+can\s+(\w+)\s+(.+)$/i.exec(text))) {
    const role = roleNamed(spec, m[1]!);
    const action = ACTION_WORDS[m[2]!.toLowerCase()];
    const table = tableNamed(spec, m[3]!);
    if (role && action && table) {
      for (const other of spec.requirements.roles) {
        const prev = b.permissions.find((p) => p.roleId === other.id && p.resource === table)?.actions ?? [];
        const next = other.name === role ? [...new Set([...prev, action])] : prev.filter((a) => a !== action);
        if (next.length !== prev.length || other.name === role)
          ops.push({ op: "setPermission", role: other.name, resource: table, actions: next });
      }
    }
  } else if ((m = /\b(?:every|each)\s+(night|day|hour|week|monday)\b/i.exec(lower)) || /\b(daily|nightly|hourly|weekly)\b/.test(lower)) {
    const word = (m?.[1] ?? /\b(daily|nightly|hourly|weekly)\b/.exec(lower)![1]!).toLowerCase();
    const cron = /hour/.test(word) ? "0 * * * *" : /week|monday/.test(word) ? "0 9 * * 1" : /night/.test(word) ? "0 2 * * *" : "0 9 * * *";
    const what = text.replace(/\b(?:every|each)\s+\w+|\b(?:daily|nightly|hourly|weekly)\b/gi, "").trim().replace(/\s+/g, " ");
    const name = what ? what.charAt(0).toUpperCase() + what.slice(1, 60) : "Scheduled job";
    if (!b.jobs.some((j) => sameItemName(j.name, name)))
      ops.push({ op: "addJob", name, trigger: "schedule", schedule: cron, description: text });
  } else if ((m = /\badd\s+(?:an?\s+)?env(?:ironment)?\s+var(?:iable)?s?\s+([A-Za-z0-9_, ]+)$/i.exec(text))) {
    for (const n of m[1]!.split(/[,\s]+/).filter(Boolean))
      if (!b.envVars.some((v) => v.name === n.toUpperCase())) ops.push({ op: "addEnvVar", name: n.toUpperCase() });
  } else if ((m = /\bcrud\b.*?\bfor\s+(?!every|all)(\w+)/i.exec(lower))) {
    const table = tableNamed(spec, m[1]!);
    if (table) ops.push({ op: "generateCrud", table });
  } else {
    // "Generate CRUD for every table" and anything else: an API for every entity table.
    const existing = new Set(b.endpoints.flatMap((e) => e.tables));
    for (const t of entityTables) if (!existing.has(t.id)) ops.push({ op: "generateCrud", table: t.name });
    const have = new Set(b.envVars.map((v) => v.name));
    for (const v of requiredEnvVars(spec)) if (!have.has(v.name)) ops.push({ op: "addEnvVar", ...v });
    if (ops.length === 0)
      return {
        reply: `The API already covers every table. ${MOCK_MODULE_HELP.backend}`,
        ops: [],
      };
  }

  return {
    reply: ops.length
      ? `Mock draft: ${ops.length} backend change${ops.length === 1 ? "" : "s"}. Set an API key for designs tailored to your request.`
      : MOCK_MODULE_HELP.backend!,
    ops,
  };
}

const pageNamed = (spec: Spec, word: string) => {
  const w = word.trim().toLowerCase();
  return spec.frontend.pages.find(
    (p) => p.name.toLowerCase() === w || singularize(p.name.toLowerCase()) === singularize(w) || p.route === `/${w}`,
  )?.name;
};

function frontendDraft(spec: Spec, request: string): MockDraft {
  const text = request.trim();
  const lower = text.toLowerCase();
  const ops: FrontendOp[] = [];
  let m: RegExpExecArray | null;

  if ((m = /\b(?:use|switch to)\s+(react|vite|next(?:\.?js)?)\b/i.exec(lower))) {
    ops.push({ op: "setFramework", framework: /next/.test(m[1]!) ? "next-app" : "react-vite" });
  } else if ((m = /\b(?:put|show)\s+(.+?)\s+in\s+the\s+(?:main\s+)?(?:menu|nav(?:igation)?)\b/i.exec(text))) {
    const pages = m[1]!.split(LIST).map((w) => pageNamed(spec, w)).filter((x): x is string => Boolean(x));
    if (pages.length) ops.push({ op: "setMenu", pages });
  } else if ((m = /\blink\s+(?:the\s+)?(.+?)\s+(?:page\s+)?to\s+(?:the\s+)?(.+?)(?:\s+page)?$/i.exec(text))) {
    const from = pageNamed(spec, m[1]!);
    const to = pageNamed(spec, m[2]!);
    if (from && to) ops.push({ op: "addLink", from, to });
  } else if ((m = /\bremove\s+(?:the\s+)?(.+?)\s+page\b/i.exec(text))) {
    const page = pageNamed(spec, m[1]!);
    if (page) ops.push({ op: "removePage", page });
  } else if ((m = /\b(?:add|create)\s+(?:an?\s+)?(.+?)\s+(?:page|screen)\b(.*)$/i.exec(text))) {
    let name = title(m[1]!.replace(/\b(?:new|the)\b/gi, "").trim());
    const rest = m[2] ?? "";
    let route = `/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    // "a dashboard for admins" → restricted to the Admin role
    const forRole = /\bfor\s+(\w+)/i.exec(`${m[1]} ${rest}`);
    const role = forRole ? roleNamed(spec, forRole[1]!) : undefined;
    if (role && name.toLowerCase().includes(" for ")) name = title(name.replace(/\s+for\s+\w+$/i, ""));
    if (role) route = `/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    const loads = /\bloads?\s+(?:the\s+)?(\w+)/i.exec(rest);
    const endpoint = loads
      ? spec.backend.endpoints.find(
          (e) => e.method === "GET" && singularize(e.resource.replace(/-/g, "_")) === singularize(loads[1]!.toLowerCase()),
        )
      : undefined;
    if (!pageNamed(spec, name))
      ops.push({
        op: "addPage",
        name,
        route,
        purpose: text,
        ...(role ? { roles: [role] } : {}),
        ...(endpoint ? { data: [{ endpoint: `${endpoint.method} ${endpoint.path}` }] } : {}),
        inMenu: !route.includes("["),
      });
  } else if (generatedPages(spec).length > 0) {
    ops.push({ op: "generatePages" });
  } else {
    return { reply: `Every page the API needs already exists. ${MOCK_MODULE_HELP.frontend}`, ops: [] };
  }

  return {
    reply: ops.length
      ? `Mock draft: ${ops.length} frontend change${ops.length === 1 ? "" : "s"}. Set an API key for designs tailored to your request.`
      : MOCK_MODULE_HELP.frontend!,
    ops,
  };
}

const NAMED_COLORS: Record<string, string> = {
  green: "#15803d",
  blue: "#2563eb",
  red: "#dc2626",
  purple: "#7c3aed",
  violet: "#7c3aed",
  orange: "#ea580c",
  pink: "#db2777",
  teal: "#0f766e",
  yellow: "#ca8a04",
  indigo: "#4f46e5",
  black: "#111827",
};

/** Preset by the feel described in a request or the app pitch. */
const PRESET_WORDS: [RegExp, string][] = [
  [/\b(calm|health|clinic|wellness|medical|trust)/, "calm-health"],
  [/\b(playful|fun|kids|social|bright)/, "playful"],
  [/\b(dark|developer|dev tool|terminal|minimal)/, "dark-dev"],
  [/\b(editorial|blog|magazine|news|docs|serif)/, "editorial"],
  [/\b(fintech|finance|bank|money|invest|crypto)/, "fintech"],
  [/\b(shop|store|market|ecommerce|e-commerce|warm|food|restaurant)/, "warm-market"],
  [/\b(nature|eco|outdoor|garden|organic)/, "nature"],
];

function designDraft(spec: Spec, request: string): MockDraft {
  const lower = request.toLowerCase();
  const ops: DesignOp[] = [];
  let m: RegExpExecArray | null;
  const font = FONTS.find((f) => lower.includes(f.toLowerCase()));

  const colorHex = (word: string | undefined) => (word && /^#[0-9a-f]{6}$/.test(word) ? word : word ? NAMED_COLORS[word] : undefined);
  // Only a real colour counts ("make it feel calm" is a mood, handled by the preset match below).
  if (
    (m = /\b(primary|brand|secondary|accent)\s+colou?r\s+(?:to\s+)?(#[0-9a-f]{6}|\w+)|\bmake\s+(?:it|the\s+(?:primary|brand)\s+colou?r)\s+(#[0-9a-f]{6}|\w+)/.exec(lower)) &&
    colorHex(m[2] ?? m[3])
  ) {
    const token = (m[1] === "brand" || !m[1] ? "primary" : m[1]) as "primary" | "secondary" | "accent";
    ops.push({ op: "setColor", token, value: colorHex(m[2] ?? m[3])! }, { op: "fixContrast" });
  } else if (/\bfix\b.*\bcontrast\b|\bcontrast\b.*\bfix\b|\baccessib/.test(lower)) {
    ops.push({ op: "fixContrast" });
  } else if (font) {
    ops.push(/\bheading/.test(lower) ? { op: "setTypography", heading: font } : { op: "setTypography", heading: font, body: font });
  } else if (/\bserif\b/.test(lower) && /\bheading/.test(lower)) {
    ops.push({ op: "setTypography", heading: "Playfair Display" });
  } else if (/\b(round|rounded|pill)\b/.test(lower) && !/\bplayful\b/.test(lower)) {
    ops.push({ op: "setShape", radius: 16 });
  } else if (/\b(sharp|square)\b/.test(lower)) {
    ops.push({ op: "setShape", radius: 2 });
  } else if (/\b(compact|dense|spacious|airy)\b/.test(lower)) {
    ops.push({ op: "setShape", density: /compact|dense/.test(lower) ? "compact" : "spacious" });
  } else {
    const haystack = `${lower} ${spec.requirements.pitch.toLowerCase()} ${spec.requirements.appName.toLowerCase()}`;
    const preset = PRESET_WORDS.find(([re]) => re.test(haystack))?.[1] ?? "clean-saas";
    ops.push({ op: "applyPreset", preset });
  }

  return {
    reply: ops.length
      ? `Mock draft: ${ops.length} design change${ops.length === 1 ? "" : "s"}. Set an API key for designs tailored to your request.`
      : MOCK_MODULE_HELP.design!,
    ops,
  };
}

export const MOCK_MODULE_HELP: Partial<Record<ModuleId, string>> = {
  design:
    'Mock AI understands a feel ("calm and trustworthy, for a health app", "playful", "dark, minimal, developer tool"), "make the primary colour green", "use Poppins", "serif headings", "rounded corners", "compact" and "fix contrast".',
  frontend:
    'Mock AI understands "create a page for every resource", "add a dashboard page for admins", "add a checkout page that loads the cart", "put Home, Products and Cart in the main menu", "link Products to Cart", "remove the Cart page" and "use React".',
  requirements:
    'Mock AI understands "a booking app for a hair salon" (any app idea), "add features search and export", "add role Manager", "mark Reviews as later", "remove feature Tags", "rename the app to Foo" and "write stories".',
  backend:
    'Mock AI understands "generate CRUD endpoints for every table", "CRUD for orders", "only admins can delete products", "send a reminder email every night", "use JWT", "use OAuth with GitHub", "use Express" and "add env var STRIPE_KEY".',
};

export function mockModuleDraft(module: ModuleId, spec: Spec, request: string): MockDraft {
  switch (module) {
    case "requirements":
      return requirementsDraft(spec, request);
    case "backend":
      return backendDraft(spec, request);
    case "frontend":
      return frontendDraft(spec, request);
    case "design":
      return designDraft(spec, request);
    default:
      return { reply: MOCK_MODULE_HELP[module] ?? "The mock AI does not cover this module.", ops: [] };
  }
}
