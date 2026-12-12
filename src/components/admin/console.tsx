"use client";

import {
  ArrowLeft,
  Bot,
  Building2,
  CreditCard,
  Gauge,
  Layers,
  LifeBuoy,
  ScrollText,
  Server,
  ShieldAlert,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Toaster } from "sonner";
import { useIsDark } from "@/components/theme";
import { cn } from "@/lib/utils";
import { AuditSection, OverviewSection, PlansSection, UpgradesSection, UsersSection } from "./admin";
import { AiSection, ContentSection, ModerationSection, SupportSection, SystemSection } from "./admin-ops";
import { WorkspacesSection } from "./admin-workspaces";

/** The admin console shell: a grouped sidebar and the selected section. */

export const ADMIN_SECTIONS = [
  "overview",
  "users",
  "workspaces",
  "upgrades",
  "support",
  "plans",
  "ai",
  "content",
  "moderation",
  "audit",
  "system",
] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

const NAV: { group: string; items: { id: AdminSection; label: string; icon: ReactNode }[] }[] = [
  {
    group: "Customers",
    items: [
      { id: "overview", label: "Overview", icon: <Gauge /> },
      { id: "users", label: "Users", icon: <Users /> },
      { id: "workspaces", label: "Workspaces", icon: <Building2 /> },
      { id: "upgrades", label: "Upgrade requests", icon: <CreditCard /> },
      { id: "support", label: "Support", icon: <LifeBuoy /> },
    ],
  },
  {
    group: "Product",
    items: [
      { id: "plans", label: "Plans", icon: <Layers /> },
      { id: "ai", label: "AI", icon: <Bot /> },
      { id: "content", label: "Content and switches", icon: <SlidersHorizontal /> },
    ],
  },
  {
    group: "Safety",
    items: [
      { id: "moderation", label: "Moderation", icon: <ShieldAlert /> },
      { id: "audit", label: "Audit log", icon: <ScrollText /> },
      { id: "system", label: "System", icon: <Server /> },
    ],
  },
];

export function AdminConsole({ section, me }: { section: AdminSection; me: { id: string; email: string } }) {
  const router = useRouter();
  const dark = useIsDark();
  const go = (s: AdminSection) => router.replace(s === "overview" ? "/admin" : `/admin?section=${s}`, { scroll: false });
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6 md:grid-cols-[208px_1fr]">
      <aside className="md:sticky md:top-20 md:self-start">
        <Link href="/projects" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Projects
        </Link>
        <nav aria-label="Admin" className="flex gap-4 overflow-x-auto md:flex-col">
          {NAV.map((g) => (
            <div key={g.group} className="shrink-0">
              <p className="mb-1 px-2.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{g.group}</p>
              <div className="flex gap-1 md:flex-col">
                {g.items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    aria-current={section === it.id ? "page" : undefined}
                    onClick={() => go(it.id)}
                    className={cn(
                      "flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-[13px] whitespace-nowrap transition-colors [&_svg]:size-4",
                      section === it.id ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    {it.icon}
                    {it.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <p className="mt-4 hidden truncate px-2.5 text-xs text-muted-foreground md:block" title={me.email}>
          Signed in as {me.email}
        </p>
      </aside>
      <div className="min-w-0">
        {section === "overview" && <OverviewSection go={go} />}
        {section === "users" && <UsersSection me={me.id} />}
        {section === "workspaces" && <WorkspacesSection />}
        {section === "upgrades" && <UpgradesSection />}
        {section === "support" && <SupportSection />}
        {section === "plans" && <PlansSection />}
        {section === "ai" && <AiSection />}
        {section === "content" && <ContentSection />}
        {section === "moderation" && <ModerationSection goUsers={() => go("users")} />}
        {section === "audit" && <AuditSection />}
        {section === "system" && <SystemSection />}
      </div>
      <Toaster theme={dark ? "dark" : "light"} position="bottom-right" />
    </div>
  );
}
