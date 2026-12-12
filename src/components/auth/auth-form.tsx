"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/fields";
import type { PlanId } from "@/core/plans";
import { safeNext } from "@/lib/safe-next";
import { PasswordInput } from "./password-input";

type Mode = "login" | "register";

/** sessionStorage key for the dev-only verification link returned at sign-up (email off). */
export const DEV_VERIFY_KEY = "archly:dev-verify-url";

const COPY: Record<Mode, { title: string; action: string; alt: string; altLink: string; altHref: string }> = {
  login: {
    title: "Sign in to Archly",
    action: "Sign in",
    alt: "New here?",
    altLink: "Create an account",
    altHref: "/register",
  },
  register: {
    title: "Create your account",
    action: "Create account",
    alt: "Already have an account?",
    altLink: "Sign in",
    altHref: "/login",
  },
};

export function AuthForm({ mode, next, plan }: { mode: Mode; next?: string; plan?: PlanId }) {
  const router = useRouter();
  const target = safeNext(next);
  const copy = COPY[mode];
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body =
        mode === "register"
          ? { email, password, ...(name.trim() ? { name } : {}), ...(plan && plan !== "free" ? { plan } : {}) }
          : { email, password };
      let res: Response;
      try {
        res = await fetch(`/api/auth/${mode}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch {
        throw new Error("Couldn't reach the server.");
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string; devVerifyUrl?: string };
      if (!res.ok) throw new Error(data.error ?? `Something went wrong (${res.status}).`);
      // With email off in development, onboarding shows this link straight away.
      if (data.devVerifyUrl) sessionStorage.setItem(DEV_VERIFY_KEY, data.devVerifyUrl);
      // New accounts answer a few questions (and see the plan they picked) before their first project.
      router.replace(
        mode === "register" ? `/onboarding${target === "/projects" ? "" : `?next=${encodeURIComponent(target)}`}` : target,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  };

  const altHref = target === "/projects" ? copy.altHref : `${copy.altHref}?next=${encodeURIComponent(target)}`;

  return (
    <div className="w-full max-w-sm">
      <Link
        href="/"
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Back to home
      </Link>
      <form onSubmit={(e) => void submit(e)} className="surface w-full p-6">
        <h1 className="text-xl font-semibold tracking-tight">{copy.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your projects, versions and AI chats are saved to your account.
        </p>

        <div className="mt-5 space-y-3">
          {mode === "register" && (
            <div className="space-y-1">
              <Label htmlFor="name">Name (optional)</Label>
              <Input
                id="name"
                className="h-9"
                autoComplete="name"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
          <div className="space-y-1">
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
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              {mode === "login" && (
                <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
                  Forgot password?
                </Link>
              )}
            </div>
            <PasswordInput
              id="password"
              className="h-9"
              required
              minLength={mode === "register" ? 8 : undefined}
              maxLength={200}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === "register" && <p className="text-xs text-muted-foreground">At least 8 characters.</p>}
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" className="mt-5 w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} {copy.action}
        </Button>

        <p className="mt-4 text-center text-sm text-muted-foreground">
          {copy.alt}{" "}
          <Link href={altHref} className="font-medium text-primary hover:underline">
            {copy.altLink}
          </Link>
        </p>
        <p className="mt-2 text-center text-xs text-muted-foreground">
          Or{" "}
          <Link href="/try" className="hover:underline">
            try the editor without an account
          </Link>
        </p>
      </form>
    </div>
  );
}
