import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ProjectsDashboard } from "@/components/projects/dashboard";
import { findTemplate } from "@/core/templates";
import { pageUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { listProjects } from "@/server/projects/service";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ template?: string | string[] }> }) {
  const { template } = await searchParams;
  const templateId = findTemplate(Array.isArray(template) ? template[0] : template)?.id;
  const user = await pageUser();
  if (!user) {
    const back = templateId ? `/projects?template=${templateId}` : "/projects";
    redirect(`/login?next=${encodeURIComponent(back)}`);
  }
  const projects = await listProjects(await getDb(), user.id);
  return (
    <AuthShell center={false}>
      <ProjectsDashboard initial={projects} userName={user.name || user.email} initialTemplate={templateId} />
    </AuthShell>
  );
}
