import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ProjectsDashboard } from "@/components/projects/dashboard";
import { findTemplate } from "@/core/templates";
import { isAdmin } from "@/server/account/service";
import { pageSettings } from "@/server/admin/settings";
import { pageUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { listProjects } from "@/server/projects/service";
import { pageWorkspace } from "@/server/workspaces/current";
import { listWorkspaces } from "@/server/workspaces/service";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ template?: string | string[] }> }) {
  const { template } = await searchParams;
  const templateId = findTemplate(Array.isArray(template) ? template[0] : template)?.id;
  const user = await pageUser();
  if (!user) {
    const back = templateId ? `/projects?template=${templateId}` : "/projects";
    redirect(`/login?next=${encodeURIComponent(back)}`);
  }
  // New accounts finish onboarding first (accounts from before it existed never have this flag).
  if (user.onboardingPending === true) redirect("/onboarding");
  const db = await getDb();
  const { workspace, role } = await pageWorkspace(db, user);
  const [projects, workspaces] = await Promise.all([listProjects(db, user.id, workspace.id), listWorkspaces(db, user)]);
  return (
    <AuthShell center={false}>
      <ProjectsDashboard
        initial={projects}
        userName={user.name || user.email}
        initialTemplate={templateId}
        workspaces={workspaces}
        currentWorkspace={workspace.id}
        role={role}
        isAdmin={isAdmin(user)}
        hiddenTemplates={(await pageSettings()).hiddenTemplates}
      />
    </AuthShell>
  );
}
