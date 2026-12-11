import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SettingsPage } from "@/components/account/settings";
import type { SettingsTab } from "@/components/account/settings";
import { AuthShell } from "@/components/auth/auth-shell";
import { accountOf } from "@/server/account/service";
import { pageUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { pageWorkspace } from "@/server/workspaces/current";

export const metadata: Metadata = { title: "Settings" };

// Mirrors SETTINGS_TABS (values from a client module can't be read on the server).
const TABS: readonly SettingsTab[] = ["profile", "security", "plan", "members", "help"];

export default async function Settings({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab: raw } = await searchParams;
  const asked = Array.isArray(raw) ? raw[0] : raw;
  const tab: SettingsTab = TABS.find((t) => t === asked) ?? "profile";
  const user = await pageUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/settings?tab=${tab}`)}`);
  const db = await getDb();
  const [account, { workspace, role }] = await Promise.all([accountOf(db, user), pageWorkspace(db, user)]);
  return (
    <AuthShell center={false}>
      <SettingsPage
        account={account}
        workspace={{ id: workspace.id, name: workspace.name, personal: Boolean(workspace.personal), role }}
        tab={tab}
      />
    </AuthShell>
  );
}
