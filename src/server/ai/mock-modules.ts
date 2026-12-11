import { sameItemName } from "@/core/modules/common";
import type { ModuleId } from "@/core/modules/common";
import type { RequirementsOp } from "@/core/modules/requirements/ops";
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

export const MOCK_MODULE_HELP: Partial<Record<ModuleId, string>> = {
  requirements:
    'Mock AI understands "a booking app for a hair salon" (any app idea), "add features search and export", "add role Manager", "mark Reviews as later", "remove feature Tags", "rename the app to Foo" and "write stories".',
};

export function mockModuleDraft(module: ModuleId, spec: Spec, request: string): MockDraft {
  switch (module) {
    case "requirements":
      return requirementsDraft(spec, request);
    default:
      return { reply: MOCK_MODULE_HELP[module] ?? "The mock AI does not cover this module.", ops: [] };
  }
}
