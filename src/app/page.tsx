import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme";
import { buttonVariants } from "@/components/ui/button";

/** Temporary home page; the full landing page arrives in phase 8. */
export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-6 py-4">
        <Logo />
        <div className="flex items-center gap-2">
          <Link href="/templates" className={buttonVariants({ variant: "ghost", size: "sm", className: "h-8" })}>
            Templates
          </Link>
          <Link href="/projects" className={buttonVariants({ variant: "ghost", size: "sm", className: "h-8" })}>
            Sign in
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto flex max-w-2xl flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="rounded-full border px-3 py-1 text-xs text-muted-foreground">Draft → Review → Ship</p>
        <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
          AI drafts your schema.
          <br />
          <span className="text-primary">You approve it.</span>
        </h1>
        <p className="mt-4 text-muted-foreground">
          From a sentence to a safe, reviewed migration in under a minute.
        </p>
        <Link href="/try" className={buttonVariants({ size: "lg", className: "mt-8" })}>
          Open the editor
        </Link>
      </main>
    </div>
  );
}
