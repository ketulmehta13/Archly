import {
  ArrowRight,
  Brush,
  Check,
  Database,
  Download,
  LayoutPanelTop,
  ListChecks,
  MessageSquareText,
  Server,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { SiteBanner } from "@/components/site-banner";
import { HeaderAuth, HeroCta } from "@/components/landing/auth-aware";
import { FlowDemo } from "@/components/landing/flow-demo";
import { EditorShot, ModuleFlow } from "@/components/landing/product-visuals";
import { TemplateIcon } from "@/components/templates/template-icon";
import { ThemeToggle } from "@/components/theme";
import { buttonVariants } from "@/components/ui/button";
import { DEFAULT_PLANS, priceLabel } from "@/core/plans";
import { TEMPLATES } from "@/core/templates";
import { cn } from "@/lib/utils";
import { pageSettings } from "@/server/admin/settings";

/** Admin edits to the headline, banner and template list show up within a minute. */
export const revalidate = 60;

export const metadata: Metadata = {
  title: { absolute: "Archly: the AI app architect" },
  description:
    "Turn an app idea into a complete blueprint: requirements, database, backend, frontend and design. Every AI change is reviewed before it lands, then exported as a starter project.",
};

const STEPS = [
  {
    icon: MessageSquareText,
    title: "Describe the idea",
    body: "A few sentences about who the app is for and what they do. Archly drafts the features, roles and user stories.",
  },
  {
    icon: ShieldCheck,
    title: "Review every change",
    body: "Each module is drafted as small, validated edits. You see them highlighted, accept what fits and reject the rest.",
  },
  {
    icon: Download,
    title: "Export and build",
    body: "Download a Next.js starter that builds, plus the spec document, OpenAPI, SQL, Prisma, theme and GitHub issues.",
  },
];

const MODULES = [
  {
    icon: ListChecks,
    title: "Requirements",
    body: "Features with priority and complexity, roles, user stories and non-functional notes, with an MVP estimate.",
  },
  {
    icon: Database,
    title: "Database",
    body: "A live ERD with relations, enums and indexes, a linter with one-click fixes and rename-aware migrations.",
  },
  {
    icon: Server,
    title: "Backend",
    body: "REST endpoints generated from your tables, request and response fields, a role × action permission matrix, jobs and env vars.",
  },
  {
    icon: LayoutPanelTop,
    title: "Frontend",
    body: "Pages, routes, components and data needs, the main menu and a sitemap you can link by dragging.",
  },
  {
    icon: Brush,
    title: "Design",
    body: "Presets, colour tokens for light and dark, typography and shape, with contrast checks and a live preview.",
  },
  {
    icon: Stethoscope,
    title: "Health and export",
    body: "Cross-module checks (a feature with no page, a role with no access) roll up into one score before you export.",
  },
];

const FAQ = [
  {
    q: "What does Archly produce?",
    a: "A blueprint you can build from: requirements, a database schema with migrations, an API with permissions, pages and routes, and a design theme. The Export step turns it into a Next.js starter project, a spec document (Markdown or PDF), OpenAPI, SQL, Prisma and a list of GitHub issues.",
  },
  {
    q: "Does the AI change my project on its own?",
    a: "No. Every AI answer is a draft of small typed edits. They are validated, shown as highlights in the module, and only applied when you accept them. Undo and version history cover everything.",
  },
  {
    q: "Does the starter project really build?",
    a: "Yes. It is a Next.js App Router project with your pages, API route handlers, theme, Prisma schema and SQL. Run npm install and npm run build, then replace the in-memory store with your database.",
  },
  {
    q: "Which databases and stacks are supported?",
    a: "PostgreSQL and MySQL schemas, with SQL, Prisma and Mongoose output. The backend and frontend modules describe the app independently of the stack; the starter uses Next.js.",
  },
  {
    q: "Can I work with my team?",
    a: "Workspaces have owner, editor and viewer roles, and any project can be shared with a view or comment link.",
  },
  {
    q: "How does billing work?",
    a: "The Free plan needs no card. Paid plans are billed monthly in rupees; upgrade requests are handled from your account settings.",
  },
];

export default async function Home() {
  const site = await pageSettings();
  const hidden = new Set(site.hiddenTemplates);
  const templates = TEMPLATES.filter((t) => !hidden.has(t.id));
  const { headline, subheadline } = site.landing;
  const nav = buttonVariants({ variant: "ghost", size: "sm", className: "h-8 text-muted-foreground hover:text-foreground" });
  const plans = DEFAULT_PLANS.filter((p) => p.active);
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteBanner />
      <header className="sticky top-0 z-20 border-b border-border/60 bg-background/70 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-6">
          <Link href="/" aria-label="Archly home">
            <Logo />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-0.5 md:flex">
            <a href="#how" className={nav}>
              How it works
            </a>
            <a href="#modules" className={nav}>
              Modules
            </a>
            <a href="#pricing" className={nav}>
              Pricing
            </a>
            <a href="#faq" className={nav}>
              FAQ
            </a>
            <Link href="/templates" className={nav}>
              Templates
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            <HeaderAuth />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <section className="relative isolate overflow-hidden">
          <div className="mx-auto max-w-6xl px-6 pt-16 pb-12 text-center sm:pt-24">
            <p className="inline-flex items-center gap-2 rounded-full border bg-card/80 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
              <span className="size-1.5 rounded-full bg-added" aria-hidden /> Idea → Blueprint → Starter project
            </p>
            <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
              {headline ? (
                headline
              ) : (
                <>
                  Archly: <span className="text-primary">the AI app architect</span>
                </>
              )}
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg text-pretty text-muted-foreground">
              {subheadline ||
                "Turn an app idea into a complete blueprint: requirements, database, backend, frontend and design. Every AI change is reviewed before it lands, then exported as a starter project."}
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <HeroCta />
              <Link href="/try?template=saas" className={buttonVariants({ variant: "outline", size: "lg" })}>
                Try the demo
              </Link>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Free to start. No credit card.</p>
          </div>
          <div className="mx-auto max-w-6xl px-6 pb-10">
            <ModuleFlow />
          </div>
          <div className="mx-auto max-w-5xl px-6 pb-20">
            <EditorShot />
          </div>
        </section>

        <section id="how" className="scroll-mt-16 border-t border-border/60 py-20">
          <div className="mx-auto max-w-6xl px-6">
            <SectionHead eyebrow="How it works" title="From a paragraph to a project you can build" />
            <ol className="mt-10 grid gap-3 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="surface p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <s.icon className="size-4" aria-hidden />
                    </span>
                    <span className="text-xs font-medium text-muted-foreground tabular-nums">Step {i + 1}</span>
                  </div>
                  <h3 className="mt-4 text-[15px] font-semibold">{s.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="modules" className="scroll-mt-16 border-t border-border/60 py-20">
          <div className="mx-auto max-w-6xl px-6">
            <SectionHead
              eyebrow="Modules"
              title="One blueprint, every layer"
              body="Each module knows about the others: tag a table with the features it serves, generate endpoints from tables and pages from endpoints."
            />
            <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {MODULES.map((m) => (
                <li key={m.title} className="surface p-5">
                  <m.icon className="size-5 text-primary" aria-hidden />
                  <h3 className="mt-3 text-[15px] font-semibold">{m.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{m.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="review" className="scroll-mt-16 border-t border-border/60 py-20">
          <div className="mx-auto max-w-6xl px-6">
            <SectionHead
              eyebrow="The review loop"
              title="Every AI change is reviewed before it lands"
              body="The AI never rewrites your project. It proposes small typed edits; Archly validates them and shows exactly what changes. This example is computed by the real engine."
            />
            <div className="mt-10 text-left">
              <FlowDemo />
            </div>
          </div>
        </section>

        <section className="border-t border-border/60 py-20">
          <div className="mx-auto max-w-6xl px-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <SectionHead eyebrow="Templates" title="Or start from a proven design" align="left" />
              <Link href="/templates" className={buttonVariants({ variant: "link", className: "px-0" })}>
                All templates <ArrowRight />
              </Link>
            </div>
            <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {templates.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/try?template=${t.id}`}
                    className="surface flex h-full items-center gap-3 p-4 transition-colors duration-150 hover:border-primary/50"
                  >
                    <TemplateIcon id={t.id} className="size-5 shrink-0 text-primary" />
                    <span className="text-sm font-medium">{t.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="pricing" className="scroll-mt-16 border-t border-border/60 py-20">
          <div className="mx-auto max-w-6xl px-6">
            <SectionHead
              eyebrow="Pricing"
              title="Start free, upgrade when you ship"
              body="Prices in Indian rupees, per workspace per month."
            />
            <ul className="mx-auto mt-10 grid max-w-5xl gap-3 md:grid-cols-3">
              {plans.map((p) => (
                <li
                  key={p.id}
                  className={cn("surface relative flex flex-col p-6", p.highlighted && "border-primary/50 ring-1 ring-primary/30")}
                >
                  {p.highlighted && (
                    <span className="absolute -top-2.5 left-6 rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
                      Most popular
                    </span>
                  )}
                  <h3 className="text-[15px] font-semibold">{p.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{p.tagline}</p>
                  <p className="mt-5 flex items-baseline gap-1">
                    <span className="text-3xl font-semibold tracking-tight tabular-nums">{priceLabel(p)}</span>
                    {p.priceMonthly > 0 && <span className="text-sm text-muted-foreground">/ month</span>}
                  </p>
                  <ul className="mt-5 flex-1 space-y-2 text-sm">
                    {p.features.map((f) => (
                      <li key={f} className="flex gap-2">
                        <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href={p.id === "free" ? "/register" : `/register?plan=${p.id}`}
                    className={cn(buttonVariants({ variant: p.highlighted ? "default" : "outline" }), "mt-6 w-full")}
                  >
                    {p.id === "free" ? "Start free" : `Choose ${p.name}`}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="faq" className="scroll-mt-16 border-t border-border/60 py-20">
          <div className="mx-auto max-w-3xl px-6">
            <SectionHead eyebrow="FAQ" title="Questions, answered" />
            <div className="surface mt-10 divide-y">
              {FAQ.map((f) => (
                <details key={f.q} className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium">
                    {f.q}
                    <span
                      className="text-lg leading-none text-muted-foreground transition-transform duration-150 group-open:rotate-45"
                      aria-hidden
                    >
                      +
                    </span>
                  </summary>
                  <p className="mt-2 text-sm text-muted-foreground">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-6 pb-20">
          <div className="surface mx-auto flex max-w-5xl flex-col items-center justify-between gap-5 px-8 py-8 sm:flex-row">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Your next app starts as a paragraph</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Projects, versions and AI conversations are saved to your account.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <HeroCta />
              <Link href="/try" className={buttonVariants({ size: "lg", variant: "ghost" })}>
                Open the editor
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-muted-foreground">
          <div className="flex items-center gap-3">
            <Logo />
            <span>The AI app architect</span>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-5">
            <Link href="/try" className="hover:text-foreground">
              Editor
            </Link>
            <Link href="/templates" className="hover:text-foreground">
              Templates
            </Link>
            <a href="#pricing" className="hover:text-foreground">
              Pricing
            </a>
            <Link href="/projects" className="hover:text-foreground">
              Projects
            </Link>
            <a href="https://github.com/ketulmehta13/Archly" className="hover:text-foreground">
              GitHub
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function SectionHead({
  eyebrow,
  title,
  body,
  align = "center",
}: {
  eyebrow: string;
  title: string;
  body?: string;
  align?: "center" | "left";
}) {
  return (
    <div className={cn(align === "center" && "mx-auto max-w-2xl text-center")}>
      <p className="text-xs font-medium tracking-wide text-primary uppercase">{eyebrow}</p>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{title}</h2>
      {body && <p className="mt-3 text-[15px] text-pretty text-muted-foreground">{body}</p>}
    </div>
  );
}
