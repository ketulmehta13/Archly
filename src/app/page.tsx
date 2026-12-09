import {
  ArrowRight,
  DatabaseZap,
  FileInput,
  GitCompareArrows,
  GitPullRequest,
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
import { cn } from "@/lib/utils";
import { TEMPLATES } from "@/core/templates";

export const metadata: Metadata = {
  title: { absolute: "DraftDB: AI drafts your schema. You approve it." },
};

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Edits, never rewrites",
    body: "The AI returns small typed edits, validated before anything changes. Untouched tables stay exactly as they were.",
  },
  {
    icon: GitCompareArrows,
    title: "Real migrations",
    body: "Rename-aware ALTERs between any two versions, plus SQL, Prisma and Mongoose code that stays in sync.",
  },
  {
    icon: FileInput,
    title: "Bring your schema",
    body: "Paste SQL or Prisma, or read a live Postgres database over a read-only connection.",
  },
  {
    icon: Stethoscope,
    title: "Linter with fixes",
    body: "Missing keys, unindexed foreign keys and naming drift, fixed in one click or drafted by AI.",
  },
  {
    icon: DatabaseZap,
    title: "Ask, seed, share",
    body: "Plain-English questions become checked SQL; generate realistic seed rows; share view or comment links.",
  },
  {
    icon: GitPullRequest,
    title: "Ship as a pull request",
    body: "Open a GitHub PR with the migration file and an updated schema.prisma, ready for review.",
  },
];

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
          <div className="mx-auto max-w-6xl px-6 pt-14 pb-10 text-center sm:pt-20">
            <p className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground">
              <span className="size-1.5 rounded-full bg-[var(--added)]" aria-hidden /> Draft → Review → Ship
            </p>
            <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
              AI drafts your schema. <span className="text-primary">You approve it.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">
              Describe database changes in plain English. DraftDB drafts them as small, validated edits on a live ERD;
              you review the draft and ship a real migration.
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
          <div id="how" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-14 text-left">
            <FlowDemo />
          </div>
        </section>

        <section id="features" className="scroll-mt-16 border-t bg-muted/40 py-14">
          <div className="mx-auto max-w-6xl px-6">
            <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">Built for schemas that ship</h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <li key={f.title} className="flex gap-3 rounded-xl border bg-card p-5">
                  <f.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                  <div>
                    <h3 className="font-semibold">{f.title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{f.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="py-14">
          <div className="mx-auto max-w-6xl px-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 className="text-2xl font-semibold tracking-tight">Start from a template</h2>
              <Link href="/templates" className={buttonVariants({ variant: "link", className: "px-0" })}>
                All templates <ArrowRight />
              </Link>
            </div>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {TEMPLATES.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/try?template=${t.id}`}
                    className="flex h-full items-center gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary"
                  >
                    <TemplateIcon id={t.id} className="size-5 shrink-0 text-primary" />
                    <span className="font-medium">{t.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="px-6 py-14">
          <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-5 rounded-2xl bg-primary px-8 py-8 text-primary-foreground sm:flex-row">
            <div>
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Ship your next schema change in a minute</h2>
              <p className="mt-1 text-sm opacity-90">Free to start. Projects, versions and AI chats are saved to your account.</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Link
                href="/register"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "bg-primary-foreground text-primary shadow-none hover:bg-primary-foreground/90",
                )}
              >
                Create free account
              </Link>
              <Link
                href="/try"
                className={cn(
                  buttonVariants({ size: "lg", variant: "ghost" }),
                  "text-primary-foreground hover:bg-primary-foreground/10",
                )}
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
