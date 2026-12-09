import type { Metadata } from "next";
import { Editor } from "@/components/editor/editor";
import { findTemplate } from "@/core/templates";

export const metadata: Metadata = {
  title: "Try the editor",
  description: "Design a database schema on an ERD canvas. No sign-up needed.",
};

export default async function TryPage({ searchParams }: { searchParams: Promise<{ template?: string | string[] }> }) {
  const { template } = await searchParams;
  const id = findTemplate(Array.isArray(template) ? template[0] : template)?.id;
  return <Editor template={id} />;
}
