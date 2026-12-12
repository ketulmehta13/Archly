"use client";

import { AlertTriangle, CloudUpload, FolderOpen, Loader2, LogIn, LogOut, RefreshCw, Settings } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Menu } from "@/components/ui/overlays";
import { api } from "@/lib/project-api";
import { useSync } from "@/lib/project-sync";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/stores/workspace";

/** Small save status text: server projects sync, /try drafts stay in the browser. */
export function SaveStatus() {
  const projectId = useWorkspace((s) => s.projectId);
  const { status, error } = useSync();
  if (!projectId)
    return <span className="hidden text-xs text-muted-foreground 2xl:inline">Saved in this browser</span>;
  if (status === "conflict" || status === "error")
    return (
      <span className="flex items-center gap-1 text-xs text-destructive" title={error ?? undefined}>
        <AlertTriangle className="size-3.5" aria-hidden />
        {status === "conflict" ? "Changed elsewhere" : "Not saved"}
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => window.location.reload()}>
          <RefreshCw /> Reload
        </Button>
      </span>
    );
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
      {status === "saved" ? (
        <>
          <span className="size-1.5 rounded-full bg-added" aria-hidden /> Saved
        </>
      ) : (
        <>
          <Loader2 className="size-3 animate-spin" aria-hidden /> Saving…
        </>
      )}
    </span>
  );
}

async function signOut() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
  window.location.href = "/";
}

/** Account menu (signed in) or sign-in / save-to-account (/try). */
export function AccountArea() {
  const projectId = useWorkspace((s) => s.projectId);
  const router = useRouter();
  const [user, setUser] = useState<{ email: string; name: string } | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((r) => !cancelled && setUser(r.user))
      .catch(() => !cancelled && setUser(null));
    return () => {
      cancelled = true;
    };
  }, []);

  const saveToAccount = async () => {
    const { schema, positions, projectName } = useWorkspace.getState();
    setSaving(true);
    try {
      const { project } = await api.createProject({ name: projectName, schema, positions });
      toast.success("Saved to your projects");
      router.push(`/p/${project.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the project");
      setSaving(false);
    }
  };

  if (user === undefined) return <span className="size-7" aria-hidden />;
  if (!user)
    return (
      <Link href="/login?next=/try" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-8")}>
        <LogIn /> <span className="max-lg:sr-only">Sign in to save</span>
      </Link>
    );

  const initial = (user.name || user.email).trim().charAt(0).toUpperCase();
  return (
    <>
      {!projectId && (
        <Button size="sm" variant="outline" className="h-8" disabled={saving} onClick={() => void saveToAccount()}>
          {saving ? <Loader2 className="animate-spin" /> : <CloudUpload />} Save to projects
        </Button>
      )}
      <Menu
        label="Account"
        trigger={
          <button
            type="button"
            aria-label={`Account: ${user.email}`}
            title={user.email}
            className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary ring-1 ring-primary/20 transition-colors hover:bg-primary/15"
          >
            {initial}
          </button>
        }
        items={[
          { label: "Projects", icon: <FolderOpen />, onSelect: () => router.push("/projects") },
          { label: "Settings", icon: <Settings />, onSelect: () => router.push("/settings") },
          "separator",
          { label: "Sign out", icon: <LogOut />, onSelect: () => void signOut() },
        ]}
      />
    </>
  );
}
