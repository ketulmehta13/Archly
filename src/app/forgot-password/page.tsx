import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotForm } from "@/components/auth/password-reset";
import { pageUser } from "@/server/auth";

export const metadata: Metadata = { title: "Reset password" };

export default async function ForgotPasswordPage() {
  if (await pageUser()) redirect("/projects");
  return (
    <AuthShell>
      <ForgotForm />
    </AuthShell>
  );
}
