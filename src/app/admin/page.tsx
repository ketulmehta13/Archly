import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdminConsole } from "@/components/admin/console";
import type { AdminSection } from "@/components/admin/console";
import { AuthShell } from "@/components/auth/auth-shell";
import { isAdmin } from "@/server/account/service";
import { pageUser } from "@/server/auth";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

// Mirrors ADMIN_SECTIONS (values from a client module can't be read on the server).
const SECTIONS: readonly AdminSection[] = [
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
];

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ section?: string | string[] }> }) {
  const { section: raw } = await searchParams;
  const asked = Array.isArray(raw) ? raw[0] : raw;
  const section = SECTIONS.find((s) => s === asked) ?? "overview";
  const user = await pageUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/admin")}`);
  // Admin pages don't exist for anyone else.
  if (!isAdmin(user)) notFound();
  return (
    <AuthShell center={false}>
      <AdminConsole section={section} me={{ id: user.id, email: user.email }} />
    </AuthShell>
  );
}
