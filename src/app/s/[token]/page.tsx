import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SharedView } from "@/components/share/shared-view";
import { pageUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { HttpError } from "@/server/http";
import { sharedView } from "@/server/projects/sharing";

type Props = { params: Promise<{ token: string }> };

// Shared schemas are private to whoever holds the link: keep them out of search engines.
export const metadata: Metadata = { title: "Shared schema", robots: { index: false, follow: false } };

export default async function SharedSchemaPage({ params }: Props) {
  const { token } = await params;
  const [db, viewer] = await Promise.all([getDb(), pageUser()]);
  let view;
  try {
    view = await sharedView(db, token, viewer);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  }
  return (
    <SharedView
      token={token}
      role={view.role}
      project={view.project}
      comments={view.comments}
      viewer={viewer ? { name: viewer.name } : null}
    />
  );
}
