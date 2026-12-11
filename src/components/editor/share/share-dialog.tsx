"use client";

import { Check, Copy, Eye, Link2, Loader2, MessageSquare, Share2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/project-api";
import type { ShareDTO, ShareRole } from "@/lib/project-api";
import { useWorkspace } from "@/stores/workspace";

const ROLE_META: Record<ShareRole, { label: string; help: string; icon: typeof Eye }> = {
  view: { label: "Can view", help: "See the diagram, SQL and comments.", icon: Eye },
  comment: { label: "Can comment", help: "View, plus comment on tables.", icon: MessageSquare },
};

const shareUrl = (token: string) => `${window.location.origin}/s/${token}`;

function ShareRow({ share, onRevoke }: { share: ShareDTO; onRevoke: () => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const Icon = ROLE_META[share.role].icon;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl(share.token));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy to the clipboard");
    }
  };
  return (
    <li className="flex items-center gap-2 rounded-lg border bg-background p-2">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium">{ROLE_META[share.role].label}</p>
        <p className="truncate font-mono text-[11px] text-muted-foreground">/s/{share.token}</p>
      </div>
      <Button size="sm" variant="outline" onClick={() => void copy()}>
        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await onRevoke();
          setBusy(false);
        }}
      >
        Revoke
      </Button>
    </li>
  );
}

function ShareBody({ projectId }: { projectId: string }) {
  const [shares, setShares] = useState<ShareDTO[] | null>(null);
  const [creating, setCreating] = useState<ShareRole | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .shares(projectId)
      .then((r) => alive && setShares(r.shares))
      .catch((e: unknown) => {
        if (alive) setShares([]);
        toast.error(e instanceof Error ? e.message : "Couldn't load links.");
      });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const create = async (role: ShareRole) => {
    setCreating(role);
    try {
      const { share } = await api.createShare(projectId, role);
      setShares((s) => [...(s ?? []), share]);
      await navigator.clipboard.writeText(shareUrl(share.token)).then(
        () => toast.success("Link created and copied"),
        () => toast.success("Link created"),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the link.");
    } finally {
      setCreating(null);
    }
  };

  const revoke = async (share: ShareDTO) => {
    try {
      await api.revokeShare(projectId, share.id);
      setShares((s) => (s ?? []).filter((x) => x.id !== share.id));
      toast.success("Link revoked");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't revoke the link.");
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-2 sm:grid-cols-2">
        {(["view", "comment"] as const).map((role) => {
          const Icon = ROLE_META[role].icon;
          return (
            <button
              key={role}
              type="button"
              disabled={creating !== null}
              onClick={() => void create(role)}
              className="flex items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:border-primary/60 hover:bg-muted disabled:opacity-60"
            >
              {creating === role ? (
                <Loader2 className="mt-0.5 size-4 animate-spin" aria-hidden />
              ) : (
                <Icon className="mt-0.5 size-4 text-primary" aria-hidden />
              )}
              <span>
                <span className="block text-sm font-medium">New “{ROLE_META[role].label.toLowerCase()}” link</span>
                <span className="block text-xs text-muted-foreground">{ROLE_META[role].help}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div>
        <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Active links</h3>
        {shares === null ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading…
          </p>
        ) : shares.length === 0 ? (
          <p className="text-xs text-muted-foreground">No links yet. Anyone with a link can open it without an account.</p>
        ) : (
          <ul className="space-y-2">
            {shares.map((s) => (
              <ShareRow key={s.id} share={s} onRevoke={() => revoke(s)} />
            ))}
          </ul>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Links show the latest saved schema and never allow edits. Revoking a link takes effect immediately.
      </p>
    </div>
  );
}

/** Top-bar Share button (projects only). */
export function ShareButton() {
  const projectId = useWorkspace((s) => s.projectId);
  const [open, setOpen] = useState(false);
  if (!projectId) return null;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="outline" size="sm" className="h-8" aria-label="Share">
          <Share2 /> <span className="hidden xl:inline">Share</span>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[min(94vw,560px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 text-card-foreground shadow-xl">
          <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
            <Link2 className="size-4 text-primary" aria-hidden /> Share this project
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            Send a read-only link, or one that lets reviewers comment on tables.
          </Dialog.Description>
          {open && <ShareBody projectId={projectId} />}
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close" className="absolute top-3 right-3">
              <X />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
