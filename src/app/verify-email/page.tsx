import type { Metadata } from "next";
import { VerifyEmail } from "@/components/account/journey";
import { AuthShell } from "@/components/auth/auth-shell";
import { pageUser } from "@/server/auth";

export const metadata: Metadata = { title: "Verify your email", referrer: "no-referrer" };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  const user = await pageUser();
  return (
    <AuthShell>
      <VerifyEmail token={(Array.isArray(token) ? token[0] : token) ?? ""} signedIn={Boolean(user)} />
    </AuthShell>
  );
}
