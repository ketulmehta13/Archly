import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ProjectsDashboard } from "@/components/projects/dashboard";
import { pageUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { listProjects } from "@/server/projects/service";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage() {
  const user = await pageUser();
  if (!user) redirect("/login?next=/projects");
  const projects = await listProjects(await getDb(), user.id);
  return (
    <AuthShell center={false}>
      <ProjectsDashboard initial={projects} userName={user.name || user.email} />
    </AuthShell>
  );
}
