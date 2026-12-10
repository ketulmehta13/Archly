"use client";

import { ArrowRight, FolderOpen } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The landing page is static, so it can't know who is signed in when it is
 * rendered. These buttons ask once after load and switch to "Your projects"
 * for signed-in visitors instead of offering to sign in again.
 */
function useSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/auth", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((d: { user: unknown }) => alive && setSignedIn(Boolean(d.user)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return signedIn;
}

/** Header: "Sign in · Start free", or "Your projects" when signed in. */
export function HeaderAuth() {
  const signedIn = useSignedIn();
  const nav = buttonVariants({ variant: "ghost", size: "sm", className: "h-8" });
  if (signedIn)
    return (
      <Link href="/projects" className={buttonVariants({ size: "sm", className: "h-8" })}>
        <FolderOpen /> Your projects
      </Link>
    );
  return (
    <>
      <Link href="/login" className={nav}>
        Sign in
      </Link>
      <Link href="/register" className={buttonVariants({ size: "sm", className: "h-8" })}>
        Start free
      </Link>
    </>
  );
}

/** Hero call to action: sign up, or go straight to your projects. */
export function HeroCta({ className }: { className?: string }) {
  const signedIn = useSignedIn();
  return (
    <Link href={signedIn ? "/projects" : "/register"} className={cn(buttonVariants({ size: "lg" }), className)}>
      {signedIn ? "Open your projects" : "Start drafting free"} <ArrowRight />
    </Link>
  );
}
