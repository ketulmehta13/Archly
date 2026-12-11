"use client";

import { ArrowLeft, Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/fields";
import { PasswordInput } from "./password-input";

/** Forgot-password and reset-password forms, in the same card as sign-in. */

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Couldn't reach the server.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Something went wrong (${res.status}).`);
  return data;
}

function Card({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="w-full max-w-sm">
      <Link
        href="/login"
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Back to sign in
      </Link>
      <div className="w-full rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{intro}</p>
        {children}
      </div>
    </div>
  );
}

const ErrorLine = ({ error }: { error: string | null }) =>
  error ? (
    <p role="alert" className="mt-3 text-sm text-destructive">
      {error}
    </p>
  ) : null;

type ForgotResult = { emailOff?: boolean; devResetUrl?: string | null };

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ForgotResult | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setDone(await post<ForgotResult>("/api/auth/forgot", { email }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <Card
        title="Check your email"
        intro={<>If an account exists for {email}, we sent it a link to reset the password. The link works for one hour.</>}
      >
        <div className="mt-5 flex items-start gap-3 rounded-lg bg-muted/60 p-3 text-sm">
          <MailCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          {done.emailOff ? (
            done.devResetUrl ? (
              <p>
                Email is off in development, so here is the link:{" "}
                <a href={done.devResetUrl} className="font-medium text-primary hover:underline">
                  reset the password
                </a>
                .
              </p>
            ) : (
              <p>Email is off in development, and no account in this database uses that email.</p>
            )
          ) : (
            <p>Didn&apos;t get it? Check spam, or try again in a few minutes.</p>
          )}
        </div>
      </Card>
    );

  return (
    <Card title="Reset your password" intro="Enter your account's email and we'll send you a link to choose a new password.">
      <form onSubmit={(e) => void submit(e)}>
        <div className="mt-5 space-y-1">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            className="h-9"
            required
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <ErrorLine error={error} />
        <Button type="submit" className="mt-5 w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Send reset link
        </Button>
      </form>
    </Card>
  );
}

export function ResetForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!token)
    return (
      <Card title="Reset link missing" intro="Open the link from the email again, or ask for a new one.">
        <Link href="/forgot-password" className={buttonVariants({ className: "mt-5 w-full" })}>
          Ask for a new link
        </Link>
      </Card>
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/api/auth/reset", { token, password });
      router.replace("/projects");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <Card title="Choose a new password" intro="You'll be signed in once it's saved.">
      <form onSubmit={(e) => void submit(e)}>
        <div className="mt-5 space-y-1">
          <Label htmlFor="password">New password</Label>
          <PasswordInput
            id="password"
            className="h-9"
            required
            minLength={8}
            maxLength={200}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">At least 8 characters.</p>
        </div>
        <ErrorLine error={error} />
        {error?.includes("expired") && (
          <p className="mt-2 text-sm">
            <Link href="/forgot-password" className="font-medium text-primary hover:underline">
              Ask for a new link
            </Link>
          </p>
        )}
        <Button type="submit" className="mt-5 w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Save password
        </Button>
      </form>
    </Card>
  );
}
