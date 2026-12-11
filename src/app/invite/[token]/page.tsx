import type { Metadata } from "next";
import { InviteCard } from "@/components/account/journey";
import { AuthShell } from "@/components/auth/auth-shell";
import { pageUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { inviteInfo } from "@/server/workspaces/members";
import type { InviteInfo } from "@/server/workspaces/members";

export const metadata: Metadata = { title: "Workspace invitation", referrer: "no-referrer" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const secret = decodeURIComponent(token);
  const user = await pageUser();
  const invite: InviteInfo | null = await inviteInfo(await getDb(), secret).catch(() => null);
  return (
    <AuthShell>
      <InviteCard token={secret} invite={invite} signedInAs={user?.email ?? null} />
    </AuthShell>
  );
}
