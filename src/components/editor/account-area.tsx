"use client";

import { AlertTriangle, Check, CloudUpload, FolderOpen, Loader2, LogIn, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/project-api";
import { useSync } from "@/lib/project-sync";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/stores/workspace";

/** Save status for a server project. */
function SyncBadge() {
  const { status, error } = useSync();
  if (status === "conflict" || status === "error")
    return (
      <span className="flex items-center gap-1.5 text-xs text-destructive" title={error ?? undefined}>
        <AlertTriangle className="size-3.5" aria-hidden />
        {status === "conflict" ? "Changed elsewhere" : "Not saved"}
        <Button size="sm" variant="ghost" className="h-7" onClick={() => window.location.reload()}>
          <RefreshCw /> Reload
        </Button>
      </span>
    );
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
      {status === "saved" ? (
        <>
          <Check className="size-3.5" aria-hidden /> Saved
        </>
      ) : (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Saving…
        </>
      )}
    </span>
  );
}

/** Right side of the top bar: save status (projects) or sign-in / save-to-account (/try). */
export function AccountArea() {
  const projectId = useWorkspace((s) => s.projectId);
  const router = useRouter();
  const [user, setUser] = useState<{ email: string } | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (projectId) return;
    let cancelled = false;
    api
      .me()
      .then((r) => !cancelled && setUser(r.user))
      .catch(() => !cancelled && setUser(null));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  if (projectId)
    return (
      <>
        <SyncBadge />
        <Link href="/projects" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8")}>
          <FolderOpen /> Projects
        </Link>
      </>
    );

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

  return (
    <>
      <span className="hidden text-xs text-muted-foreground xl:inline">Saved in this browser</span>
      {user === undefined ? null : user ? (
        <Button size="sm" variant="outline" className="h-8" disabled={saving} onClick={() => void saveToAccount()}>
          {saving ? <Loader2 className="animate-spin" /> : <CloudUpload />} Save to projects
        </Button>
      ) : (
        <Link href="/login?next=/try" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-8")}>
          <LogIn /> Sign in to save
        </Link>
      )}
    </>
  );
}
