import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { SiteBanner } from "@/components/site-banner";
import { ThemeToggle } from "@/components/theme";
import { cn } from "@/lib/utils";

/** Page chrome shared by the sign-in, sign-up and projects pages. */
export function AuthShell({ children, actions, center = true }: { children: ReactNode; actions?: ReactNode; center?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteBanner />
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border/60 bg-background/70 px-6 backdrop-blur-md">
        <Link href="/" aria-label="Archly home">
          <Logo />
        </Link>
        <div className="flex items-center gap-2">
          {actions}
          <ThemeToggle />
        </div>
      </header>
      <main id="main" tabIndex={-1} className={cn("flex flex-1 flex-col px-6 py-10 outline-none", center && "items-center justify-center")}>
        {children}
      </main>
    </div>
  );
}
