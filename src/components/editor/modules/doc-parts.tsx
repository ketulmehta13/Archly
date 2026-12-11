"use client";

import { ChevronRight, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/fields";
import { Tooltip } from "@/components/ui/overlays";
import { cn } from "@/lib/utils";
import { CHANGE_CLASS } from "./use-preview";
import type { ItemChange } from "./use-preview";

/**
 * Shared building blocks of the module documents (Requirements, Backend,
 * Frontend, Design), so every module page has the same rhythm: one header with
 * the page's single primary action, sections with the same header style, rows
 * collapsed until you edit them, and calm one-line hints instead of big cards.
 */

/** Page frame: title, one-line summary and the page's one primary action. */
export function DocPage({
  title,
  summary,
  primary,
  children,
}: {
  title: string;
  summary?: ReactNode;
  primary?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-8 px-6 py-8">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold">{title}</h1>
            {summary && <p className="mt-0.5 text-sm text-muted-foreground">{summary}</p>}
          </div>
          {primary}
        </header>
        {children}
      </div>
    </div>
  );
}

/** Empty module: one small centred block with one primary action and a manual fallback. */
export function ModuleEmpty({
  icon,
  text,
  primary,
  onManual,
}: {
  icon: ReactNode;
  text: string;
  primary: ReactNode;
  onManual?: () => void;
}) {
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto px-6 py-8">
      <div className="flex max-w-sm flex-col items-center text-center">
        <div className="rounded-full bg-primary/10 p-3 text-primary [&_svg]:size-5">{icon}</div>
        <p className="mt-4 text-[15px] text-foreground">{text}</p>
        <div className="mt-5">{primary}</div>
        {onManual && (
          <button
            type="button"
            onClick={onManual}
            className="mt-3 rounded text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            or add manually
          </button>
        )}
      </div>
    </div>
  );
}

/** A text button for links inside hints ("Add one", "Go to Requirements"). */
export function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="rounded font-medium text-primary hover:underline">
      {children}
    </button>
  );
}

/**
 * A section of a module document. The header sits outside the content; the
 * optional `add` opens an inline form at the end of the list. With no items
 * the section is a single muted line with a link to fix it.
 */
export function DocSection({
  title,
  count,
  action,
  add,
  isEmpty = false,
  emptyHint,
  children,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  /** Omit for read-only users. */
  add?: { label: string; render: (close: () => void) => ReactNode };
  isEmpty?: boolean;
  emptyHint?: ReactNode;
  children?: ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  const close = () => setAdding(false);

  return (
    <section>
      <header className="mb-2 flex min-h-8 items-center gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {count !== undefined && count > 0 && <span className="text-sm text-muted-foreground tabular-nums">{count}</span>}
        <div className="ml-auto flex items-center gap-1">
          {action}
          {add && !adding && !isEmpty && (
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setAdding(true)}>
              <Plus /> {add.label}
            </Button>
          )}
        </div>
      </header>
      {isEmpty && !adding ? (
        <p className="rounded-lg bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          {emptyHint}
          {add && (
            <>
              {emptyHint ? " " : null}
              <LinkButton onClick={() => setAdding(true)}>{add.label}</LinkButton>
            </>
          )}
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          {!isEmpty && children}
          {adding && add && <div className={cn("bg-muted/30 p-3", !isEmpty && "border-t")}>{add.render(close)}</div>}
        </div>
      )}
    </section>
  );
}

/** A list row collapsed to a one-line summary; expands to edit. */
export function ExpandRow({
  summary,
  label,
  change,
  children,
}: {
  summary: ReactNode;
  /** Accessible name of the row, e.g. "Feature Checkout". */
  label: string;
  change?: ItemChange | null;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cn(change && CHANGE_CLASS[change])}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
        className="flex w-full min-w-0 items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
      >
        <ChevronRight
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-90")}
          aria-hidden
        />
        {summary}
      </button>
      {open && <div className="space-y-4 bg-muted/30 px-4 pt-2 pb-4 sm:pl-10">{children}</div>}
    </li>
  );
}

/** A labelled control inside an expanded row or form. */
export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid min-w-0 gap-1.5", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** Small uppercase tag in a row summary (MVP, public, Security…). */
export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground", className)}>
      {children}
    </span>
  );
}

/** Esc inside an inline form closes it without reaching the editor's shortcuts. */
export const closeOnEscape = (close: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Escape") return;
  e.stopPropagation();
  close();
};

/** Inline one-field add form, opened from a section's "+ Add" button. Stays open for quick entry. */
export function InlineAdd({
  placeholder,
  label,
  onAdd,
  onClose,
  mono,
}: {
  placeholder: string;
  label: string;
  onAdd: (value: string) => boolean;
  onClose: () => void;
  mono?: boolean;
}) {
  const [value, setValue] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim() && onAdd(value.trim())) setValue("");
  };
  return (
    <form onSubmit={submit} onKeyDown={closeOnEscape(onClose)} className="flex gap-2">
      <Input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className={cn(mono && "font-mono")}
      />
      <FormButtons onClose={onClose} disabled={!value.trim()} />
    </form>
  );
}

/** Add + Cancel buttons of an inline form. */
export function FormButtons({ onClose, disabled }: { onClose: () => void; disabled?: boolean }) {
  return (
    <div className="flex shrink-0 gap-1">
      <Button type="submit" size="sm" className="h-8" disabled={disabled}>
        Add
      </Button>
      <Button type="button" size="sm" variant="ghost" className="h-8" onClick={onClose}>
        Cancel
      </Button>
    </div>
  );
}

/** Quiet text input for inline editing in rows: no border until hovered or focused. */
export const quietInput = "border-transparent bg-transparent hover:border-input focus-visible:border-input focus-visible:bg-card";

export function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  if (disabled) return null;
  return (
    <Tooltip content={label}>
      <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} className="shrink-0 text-muted-foreground">
        <Trash2 />
      </Button>
    </Tooltip>
  );
}

/** Remove action at the end of an expanded row. */
export function RemoveRow({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  if (disabled) return null;
  return (
    <div className="flex justify-end">
      <Button size="sm" variant="ghost" className="h-8 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onClick}>
        <Trash2 /> {label}
      </Button>
    </div>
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
        "rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:cursor-default disabled:opacity-70",
        on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:border-primary/50 hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}
