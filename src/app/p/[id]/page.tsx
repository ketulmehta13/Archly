import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Editor } from "@/components/editor/editor";
import { pageUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { HttpError } from "@/server/http";
import {
  listMessages,
  listVersions,
  toMessageDTO,
  toProjectDTO,
  toVersionDTO,
  viewableProject,
} from "@/server/projects/service";

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Project" };

export default async function ProjectPage({ params }: Props) {
  const { id } = await params;
  const user = await pageUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/p/${id}`)}`);
  const db = await getDb();

  let project, role;
  try {
    ({ project, role } = await viewableProject(db, user.id, id));
  } catch (e) {
    // Not found and not yours look the same, so ids can't be probed.
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  }
  const [versions, messages] = await Promise.all([
    listVersions(db, user.id, project.id),
    listMessages(db, user.id, project.id),
  ]);

  return (
    <Editor
      initial={{
        project: toProjectDTO(project, role),
        versions: versions.map(toVersionDTO),
        messages: messages.map(toMessageDTO),
      }}
    />
  );
}
