import {
  ArrowRight,
  Code2,
  DatabaseZap,
  Dices,
  FileInput,
  GitCompareArrows,
  History,
  LayoutTemplate,
  MessageSquareText,
  MessagesSquare,
  Network,
  PlayCircle,
  Rocket,
  SearchCheck,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { FlowDemo } from "@/components/landing/flow-demo";
import { TemplateIcon } from "@/components/templates/template-icon";
import { ThemeToggle } from "@/components/theme";
import { buttonVariants } from "@/components/ui/button";
import { TEMPLATES } from "@/core/templates";

export const metadata: Metadata = {
  title: { absolute: "DraftDB: AI drafts your schema. You approve it." },
};

const STEPS = [
  {
    icon: MessageSquareText,
    title: "Describe",
    body: "Ask in plain English: “add an orders table linked to users with a status enum”. Scope it to one table or the whole schema.",
  },
  {
    icon: SearchCheck,
    title: "Review the draft",
    body: "The AI proposes small, validated edits. See them on the diagram in green, red and amber, then keep all of them or just some.",
  },
  {
    icon: Rocket,
    title: "Ship the migration",
    body: "Every applied draft is a version. Export the ALTER statements between any two versions, or the full SQL, Prisma or Mongoose code.",
  },
];

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Edits, never rewrites",
    body: "The AI returns typed ops that are validated (types, foreign keys, dialect rules) before anything changes. Untouched tables stay identical.",
  },
  {
    icon: Network,
    title: "A diagram that keeps up",
    body: "ERD canvas with auto-layout, drag-to-connect relations and cardinality derived from your constraints, so the picture can't disagree with the DDL.",
  },
  {
    icon: History,
    title: "Versions, undo, restore",
    body: "Each change records its ops and its prompt. Undo, redo, or restore any earlier version in one click.",
  },
  {
    icon: Code2,
    title: "Live code view",
    body: "PostgreSQL or MySQL DDL, a Prisma schema and Mongoose models, always in sync with the canvas.",
  },
  {
    icon: GitCompareArrows,
    title: "Real migration diffs",
    body: "Renames become RENAME, not drop and re-add. Statements are ordered to run, and risky steps are flagged before you ship.",
  },
  {
    icon: FileInput,
    title: "Bring your schema",
    body: "Paste SQL DDL or a Prisma schema, or read a live Postgres catalog over a read-only connection. Checked by the same validator as every other edit.",
  },
  {
    icon: Stethoscope,
    title: "A schema linter",
    body: "Unindexed foreign keys, missing keys and timestamps, naming drift and repeating groups, with one-click safe fixes or a fix drafted by AI.",
  },
  {
    icon: DatabaseZap,
    title: "Ask the schema",
    body: "Ask a question in plain English and get a read-only SQL query that is checked against your real tables and columns.",
  },
  {
    icon: Dices,
    title: "Seed data in one click",
    body: "Realistic rows that respect your keys, enums and lengths, as SQL inserts or JSON, ordered so they load cleanly.",
  },
  {
    icon: MessagesSquare,
    title: "Share and review",
    body: "Send a read-only or comment link. Reviewers leave notes on specific tables; you see them next to the diagram.",
  },
];

function SectionTitle({ eyebrow, title, body, id }: { eyebrow: string; title: string; body?: string; id?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-medium text-primary">{eyebrow}</p>
      <h2 id={id} className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
        {title}
      </h2>
      {body && <p className="mt-3 text-muted-foreground">{body}</p>}
    </div>
  );
}

export default function Home() {
  const nav = buttonVariants({ variant: "ghost", size: "sm", className: "h-8" });
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
          <Link href="/" aria-label="DraftDB home">
            <Logo />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            <a href="#how" className={nav}>
              How it works
            </a>
            <a href="#features" className={nav}>
              Features
            </a>
            <Link href="/templates" className={nav}>
              Templates
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className={nav}>
              Sign in
            </Link>
            <Link href="/register" className={buttonVariants({ size: "sm", className: "h-8" })}>
              Start free
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="relative isolate overflow-hidden">
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[radial-gradient(var(--canvas-dot)_1px,transparent_1px)] [background-size:20px_20px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]"
          />
          <div className="mx-auto max-w-6xl px-6 pt-16 pb-12 text-center sm:pt-24">
            <p className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground">
              <span className="size-1.5 rounded-full bg-[var(--added)]" aria-hidden /> Draft → Review → Ship
            </p>
            <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
              AI drafts your schema. <span className="text-primary">You approve it.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">
              Describe database changes in plain English. DraftDB drafts them as small, validated edits on a live ERD,
              you review the draft, and ship a real migration. From a sentence to a safe, reviewed migration in under a
              minute.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/register" className={buttonVariants({ size: "lg" })}>
                Start drafting free <ArrowRight />
              </Link>
              <Link href="/try" className={buttonVariants({ variant: "outline", size: "lg" })}>
                Try it without an account
              </Link>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">No credit card. Works with PostgreSQL and MySQL.</p>
          </div>
          <div className="mx-auto max-w-6xl px-6 pb-20 text-left">
            <FlowDemo />
          </div>
        </section>

        <section id="how" className="scroll-mt-16 border-t bg-muted/40 py-20">
          <div className="mx-auto max-w-6xl px-6">
            <SectionTitle
              eyebrow="How it works"
              title="Describe → Review the draft → Ship the migration"
              body="The AI never touches your schema directly. It drafts; you decide."
            />
            <ol className="mt-12 grid gap-6 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="relative rounded-xl border bg-card p-6">
                  <span className="absolute top-6 right-6 font-mono text-sm text-muted-foreground">0{i + 1}</span>
                  <s.icon className="size-6 text-primary" aria-hidden />
                  <h3 className="mt-4 font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="py-20" aria-labelledby="demo-title">
          <div className="mx-auto max-w-4xl px-6">
            <SectionTitle
              id="demo-title"
              eyebrow="See it in action"
              title="Two minutes, one schema, zero hand-written ALTERs"
            />
            <Link
              href="/try"
              className="group relative mt-10 flex aspect-video items-center justify-center overflow-hidden rounded-2xl border bg-canvas bg-[radial-gradient(var(--canvas-dot)_1px,transparent_1px)] [background-size:16px_16px] shadow-sm"
            >
              <span className="flex flex-col items-center gap-3 px-6 text-center text-muted-foreground transition-colors group-hover:text-primary">
                <PlayCircle className="size-16" aria-hidden />
                <span className="text-sm font-medium">Demo video coming soon. Open the live editor in the meantime.</span>
              </span>
            </Link>
          </div>
        </section>

        <section id="features" className="scroll-mt-16 border-t bg-muted/40 py-20">
          <div className="mx-auto max-w-6xl px-6">
            <SectionTitle
              eyebrow="Features"
              title="Built for schemas that ship"
              body="Everything between “we need a table for that” and a migration you trust."
            />
            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <li key={f.title} className="rounded-xl border bg-card p-6">
                  <f.icon className="size-5 text-primary" aria-hidden />
                  <h3 className="mt-3 font-semibold">{f.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="py-20">
          <div className="mx-auto max-w-6xl px-6">
            <SectionTitle
              eyebrow="Templates"
              title="Don't start from a blank canvas"
              body="Production-shaped starting points with keys, indexes and delete rules already thought through."
            />
            <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {TEMPLATES.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/try?template=${t.id}`}
                    className="flex h-full flex-col rounded-xl border bg-card p-4 transition-colors hover:border-primary"
                  >
                    <TemplateIcon id={t.id} className="size-5 text-primary" />
                    <span className="mt-3 font-medium">{t.name}</span>
                    <span className="mt-1 line-clamp-3 text-xs text-muted-foreground">{t.summary}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-center">
              <Link href="/templates" className={buttonVariants({ variant: "link" })}>
                <LayoutTemplate /> Browse all templates
              </Link>
            </p>
          </div>
        </section>

        <section className="px-6 pb-24">
          <div className="mx-auto max-w-5xl rounded-2xl bg-primary px-8 py-14 text-center text-primary-foreground">
            <h2 className="text-3xl font-semibold tracking-tight">Ship your next schema change in a minute</h2>
            <p className="mx-auto mt-3 max-w-xl opacity-90">
              Free to start. Your projects, versions and AI chats are saved to your account.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href="/register"
                className={buttonVariants({
                  size: "lg",
                  className: "bg-primary-foreground text-primary hover:bg-primary-foreground/90",
                })}
              >
                Create your free account
              </Link>
              <Link
                href="/try"
                className={buttonVariants({
                  size: "lg",
                  variant: "ghost",
                  className: "text-primary-foreground hover:bg-primary-foreground/10",
                })}
              >
                Open the editor
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-muted-foreground">
          <div className="flex items-center gap-3">
            <Logo />
            <span>AI drafts your schema. You approve it.</span>
          </div>
          <nav aria-label="Footer" className="flex gap-5">
            <Link href="/try" className="hover:text-foreground">
              Editor
            </Link>
            <Link href="/templates" className="hover:text-foreground">
              Templates
            </Link>
            <Link href="/projects" className="hover:text-foreground">
              Projects
            </Link>
            <a href="https://github.com/ketulmehta13/DraftDB" className="hover:text-foreground">
              GitHub
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
