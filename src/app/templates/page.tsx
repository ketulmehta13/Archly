import { ArrowRight, Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { TemplateIcon } from "@/components/templates/template-icon";
import { buttonVariants } from "@/components/ui/button";
import { TEMPLATES, templateStats } from "@/core/templates";
import { pageSettings } from "@/server/admin/settings";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Schema templates",
  description: "Start a database schema from a production-shaped template: SaaS multi-tenant, e-commerce, CRM, blog or booking system.",
};

export default async function TemplatesPage() {
  const hidden = new Set((await pageSettings()).hiddenTemplates);
  const templates = TEMPLATES.filter((t) => !hidden.has(t.id));
  return (
    <AuthShell
      center={false}
      actions={
        <Link href="/projects" className={buttonVariants({ variant: "ghost", size: "sm", className: "h-8" })}>
          Your projects
        </Link>
      }
    >
      <div className="mx-auto w-full max-w-5xl">
        <h1 className="text-2xl font-semibold tracking-tight">Templates</h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
          Production-shaped starting points with keys, indexes and sensible delete rules already in place. Open one in the
          editor, then reshape it by hand or by asking the AI.
        </p>

        <ul className="mt-6 grid gap-3 md:grid-cols-2">
          {templates.map((t) => {
            const stats = templateStats(t.id);
            return (
              <li key={t.id} className="surface flex flex-col p-5 transition-shadow duration-150 hover:shadow-float">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10">
                    <TemplateIcon id={t.id} className="size-5 text-primary" />
                  </span>
                  <div>
                    <h2 className="font-semibold">{t.name}</h2>
                    <p className="text-xs text-muted-foreground">
                      {stats.tables.length} tables · {stats.relations} relations · {stats.enums} enum{stats.enums === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-sm text-muted-foreground">{t.summary}</p>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {t.highlights.map((h) => (
                    <li key={h} className="flex gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {stats.tables.map((name) => (
                    <span key={name} className="rounded-md border bg-background px-2 py-0.5 font-mono text-xs">
                      {name}
                    </span>
                  ))}
                </div>
                <div className="mt-5 flex flex-wrap gap-2 pt-1 md:mt-auto md:pt-5">
                  <Link href={`/try?template=${t.id}`} className={buttonVariants({ size: "sm", className: "h-8" })}>
                    Open in editor <ArrowRight />
                  </Link>
                  <Link
                    href={`/projects?template=${t.id}`}
                    className={buttonVariants({ variant: "outline", size: "sm", className: "h-8" })}
                  >
                    Create a project
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </AuthShell>
  );
}
