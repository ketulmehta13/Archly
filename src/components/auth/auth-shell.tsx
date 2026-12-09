import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme";
import { cn } from "@/lib/utils";

/** Page chrome shared by the sign-in, sign-up and projects pages. */
export function AuthShell({ children, actions, center = true }: { children: ReactNode; actions?: ReactNode; center?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-3 border-b px-6 py-3">
        <Link href="/" aria-label="DraftDB home">
          <Logo />
        </Link>
        <div className="flex items-center gap-2">
          {actions}
          <ThemeToggle />
        </div>
      </header>
      <main className={cn("flex flex-1 flex-col px-6 py-10", center && "items-center justify-center")}>{children}</main>
    </div>
  );
}
