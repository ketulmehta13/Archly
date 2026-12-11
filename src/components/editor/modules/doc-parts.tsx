"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/fields";
import { Tooltip } from "@/components/ui/overlays";
import { cn } from "@/lib/utils";

/** Shared building blocks of the module documents (Requirements, Backend, Frontend, Design). */

/** A card section of a module document, with an optional action in the header. */
export function DocSection({
  title,
  count,
  description,
  action,
  children,
  className,
}: {
  title: string;
  count?: number;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-lg border bg-card", className)}>
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {count !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
        <div className="ml-auto">{action}</div>
      </header>
      {description && <p className="border-b px-4 py-2 text-xs text-muted-foreground">{description}</p>}
      <div className="p-2">{children}</div>
    </section>
  );
}

/** Inline "add" form at the bottom of a section. */
export function AddRow({
  placeholder,
  label,
  onAdd,
  disabled,
}: {
  placeholder: string;
  label: string;
  onAdd: (value: string) => boolean;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim() && onAdd(value.trim())) setValue("");
  };
  if (disabled) return null;
  return (
    <form onSubmit={submit} className="mt-1 flex gap-2 px-2 pb-1">
      <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} aria-label={label} />
      <Button type="submit" size="sm" variant="outline" disabled={!value.trim()} className="h-8">
        <Plus /> Add
      </Button>
    </form>
  );
}

export function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  if (disabled) return null;
  return (
    <Tooltip content={label}>
      <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} className="shrink-0">
        <Trash2 />
      </Button>
    </Tooltip>
  );
}

/** Toggleable pill, used for linking items (roles, tables, features). */
export function Chip({
  label,
  on,
  onClick,
  disabled,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-full border px-2 py-0.5 text-[11px] transition-colors disabled:cursor-default disabled:opacity-70",
        on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:border-primary/50 hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

/** Previewing banner shown above a module document while a draft is under review. */
export function PreviewBanner() {
  return (
    <p className="rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-xs text-primary">
      Previewing the AI draft. Apply or discard it in the chat.
    </p>
  );
}
