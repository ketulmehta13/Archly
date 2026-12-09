import type { Metadata } from "next";
import { Editor } from "@/components/editor/editor";

export const metadata: Metadata = {
  title: "Try the editor",
  description: "Design a database schema on an ERD canvas. No sign-up needed.",
};

export default function TryPage() {
  return <Editor />;
}
