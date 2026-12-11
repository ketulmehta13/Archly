"use client";

import { ChevronRight, Copy, Plus, Settings2, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input, Kbd } from "@/components/ui/fields";
import { Drawer, Menu, Popover, Tooltip } from "@/components/ui/overlays";
import type { MenuItem } from "@/components/ui/overlays";
import { cn } from "@/lib/utils";
export { copyName } from "@/lib/naming";
import { useUi } from "@/stores/ui";
import type { AiContext } from "@/stores/ui";
import { CHANGE_CLASS } from "./use-preview";
import type { ItemChange } from "./use-preview";

/**
 * Shared building blocks of the list modules (Requirements, Backend, Frontend,
 * Design), so every page has the same rhythm: a header with the page's one
 * primary action (settings and secondary actions beside it), sections of
 * one-line rows on raised surfaces, and a detail drawer to edit a row, so the
 * page never carries large inline forms.
 */

/** Page frame: a centred column over the dot grid, with the page header. */
export function DocPage({
  title,
  summary,
  primary,
  settings,
  menu,
  children,
}: {
  title: string;
  summary?: ReactNode;
  primary?: ReactNode;
  /** A settings popover trigger (stack, framework…). */
  settings?: ReactNode;
  /** Secondary actions, in a "…" menu. */
  menu?: (MenuItem | "separator")[];
  children: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[960px] flex-col gap-6 px-6 pt-6 pb-28">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            {summary && (
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {summary}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {settings}
            {menu && menu.length > 0 && <Menu items={menu} />}
            {primary}
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

/** The module's settings (stack, framework…): a compact header button showing the current values, opening a popover. */
export function SettingsPopover({
  summary,
  children,
}: {
  summary: string;
  children: ReactNode;
}) {
  return (
    <Popover
      className="w-80"
      trigger={
        <Button
          variant="outline"
          size="sm"
          className="h-8 max-w-64 gap-1.5 text-muted-foreground hover:text-foreground"
          aria-label={`Settings: ${summary}`}
        >
          <Settings2 />
          <span className="truncate">{summary}</span>
        </Button>
      }
    >
      <p className="mb-3 text-[13px] font-semibold">Settings</p>
      <div className="grid gap-3">{children}</div>
    </Popover>
  );
}

/** Faded sample rows: what a list module looks like once filled, behind its empty state. */
export function SkeletonList({
  rows = 4,
  badge,
}: {
  rows?: number;
  badge?: boolean;
}) {
  const widths = ["w-2/5", "w-1/3", "w-1/2", "w-1/4", "w-2/5", "w-1/3"];
  return (
    <div
      aria-hidden
      className="surface w-full overflow-hidden [mask-image:linear-gradient(to_bottom,black_30%,transparent)] select-none"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="flex h-10 items-center gap-3 border-b px-3 last:border-b-0"
        >
          {badge && <span className="h-4 w-12 rounded bg-primary/15" />}
          <span
            className={cn(
              "h-2.5 rounded-full bg-foreground/10",
              widths[i % widths.length],
            )}
          />
          <span className="ml-auto h-2.5 w-16 rounded-full bg-foreground/5" />
        </div>
      ))}
    </div>
  );
}

/**
 * Empty module: a faded preview of the filled module, one sentence, the one
 * primary action, a secondary "Add manually" and the keyboard hint for the AI.
 */
export function ModuleEmpty({
  icon,
  text,
  primary,
  onManual,
  preview,
}: {
  icon: ReactNode;
  text: string;
  primary: ReactNode;
  onManual?: () => void;
  preview?: ReactNode;
}) {
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto px-6 py-10">
      <div className="flex w-full max-w-md flex-col items-center text-center">
        <div className="relative w-full">
          {preview ?? <SkeletonList />}
          <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center">
            <div className="rounded-xl border bg-card p-2.5 text-primary shadow-float [&_svg]:size-5">
              {icon}
            </div>
          </div>
        </div>
        <p className="mt-6 text-[15px] font-medium text-foreground">{text}</p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {primary}
          {onManual && (
            <Button variant="outline" onClick={onManual}>
              Add manually
            </Button>
          )}
        </div>
        <p className="mt-3 flex items-center gap-1 text-xs text-muted-foreground">
          or press <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd> to ask AI
        </p>
      </div>
    </div>
  );
}

/** A text button for links inside hints ("Add one", "Go to Requirements"). */
export function LinkButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded font-medium text-primary hover:underline"
    >
      {children}
    </button>
  );
}

/**
 * A section of a module page: a small header with a count, then its rows on a
 * raised surface. "+ Add" opens the add form in a drawer. With no items the
 * section is one muted line with a link to add the first.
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
      <header className="mb-2 flex min-h-7 items-center gap-2 px-0.5">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        {count !== undefined && count > 0 && (
          <span className="rounded-full bg-muted px-1.5 text-[11px] leading-[18px] font-medium text-muted-foreground">
            {count}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {action}
          {add && !isEmpty && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-muted-foreground hover:text-foreground"
              onClick={() => setAdding(true)}
            >
              <Plus /> {add.label}
            </Button>
          )}
        </div>
      </header>
      {isEmpty ? (
        <p className="rounded-lg border border-dashed px-4 py-3 text-[13px] text-muted-foreground">
          {emptyHint}
          {add && (
            <>
              {emptyHint ? " " : null}
              <LinkButton onClick={() => setAdding(true)}>
                {add.label}
              </LinkButton>
            </>
          )}
        </p>
      ) : (
        <div className="surface overflow-hidden">{children}</div>
      )}
      {add && (
        <Drawer
          open={adding}
          onOpenChange={setAdding}
          title={add.label}
          width="w-[min(100vw,420px)]"
        >
          {adding && add.render(close)}
        </Drawer>
      )}
    </section>
  );
}

/** "Feature Checkout" → { kind: "Feature", label: "Checkout" } for the AI context chip. */
const contextOf = (label: string): AiContext => {
  const i = label.indexOf(" ");
  return i > 0
    ? { kind: label.slice(0, i), label: label.slice(i + 1) }
    : { kind: "Item", label };
};

/**
 * A one-line list row. Clicking it opens a detail drawer with the edit form
 * (`children`); hover shows quick actions. While the drawer is open the AI
 * command bar targets this item.
 */
export function ExpandRow({
  summary,
  label,
  title,
  change,
  onRemove,
  onDuplicate,
  children,
}: {
  summary: ReactNode;
  /** Accessible name of the row, e.g. "Feature Checkout" (also the AI context). */
  label: string;
  /** Drawer title; defaults to the label. */
  title?: ReactNode;
  change?: ItemChange | null;
  onRemove?: () => void;
  onDuplicate?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const context = contextOf(label);
    useUi.getState().setAiContext(context);
    return () => {
      if (useUi.getState().aiContext?.label === context.label)
        useUi.getState().setAiContext(null);
    };
  }, [open, label]);

  return (
    <li className={cn("group relative", change && CHANGE_CLASS[change])}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={label}
        onClick={() => setOpen(true)}
        className="flex min-h-10 w-full min-w-0 items-center gap-3 px-3 py-2 text-left text-[13px] transition-colors duration-150 hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
      >
        {summary}
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground/50 transition-opacity group-hover:opacity-0"
          aria-hidden
        />
      </button>
      {(onDuplicate || onRemove) && (
        <span className="absolute top-1/2 right-2 flex -translate-y-1/2 gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
          {onDuplicate && (
            <Tooltip content="Duplicate">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Duplicate ${label}`}
                className="bg-card text-muted-foreground"
                onClick={onDuplicate}
              >
                <Copy />
              </Button>
            </Tooltip>
          )}
          {onRemove && (
            <Tooltip content="Delete">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete ${label}`}
                className="bg-card text-muted-foreground hover:text-destructive"
                onClick={onRemove}
              >
                <Trash2 />
              </Button>
            </Tooltip>
          )}
        </span>
      )}
      <Drawer
        open={open}
        onOpenChange={setOpen}
        title={title ?? contextOf(label).label}
        description={contextOf(label).kind}
        actions={
          onRemove && (
            <Tooltip content="Delete">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete ${label}`}
                className="text-muted-foreground hover:text-destructive"
                onClick={() => {
                  setOpen(false);
                  onRemove();
                }}
              >
                <Trash2 />
              </Button>
            </Tooltip>
          )
        }
      >
        <div className="space-y-4">{children}</div>
      </Drawer>
    </li>
  );
}

/** A labelled control inside a drawer or form. */
export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("grid min-w-0 gap-1.5", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** Small tag in a row summary (MVP, public, Security…). */
export function Tag({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-[5px] bg-muted px-1.5 py-0.5 text-[11px] leading-4 font-medium text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Esc inside a form closes it without reaching the editor's shortcuts. */
export const closeOnEscape = (close: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Escape") return;
  e.stopPropagation();
  close();
};

/** One-field add form, opened from a section's "+ Add" button. Stays open for quick entry. */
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
    <form onSubmit={submit} className="space-y-3">
      <Input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className={cn("h-8", mono && "font-mono")}
      />
      <FormButtons onClose={onClose} disabled={!value.trim()} />
    </form>
  );
}

/** Add + Cancel buttons of an add form. */
export function FormButtons({
  onClose,
  disabled,
}: {
  onClose: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex shrink-0 justify-end gap-1.5">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-8"
        onClick={onClose}
      >
        Cancel
      </Button>
      <Button type="submit" size="sm" className="h-8" disabled={disabled}>
        Add
      </Button>
    </div>
  );
}

/** Quiet text input for inline editing: no border until hovered or focused. */
export const quietInput =
  "border-transparent bg-transparent hover:border-input focus-visible:border-input focus-visible:bg-card";

export function RemoveButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  if (disabled) return null;
  return (
    <Tooltip content={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        onClick={onClick}
        className="shrink-0 text-muted-foreground hover:text-destructive"
      >
        <Trash2 />
      </Button>
    </Tooltip>
  );
}

/** Remove action at the end of a drawer form. */
export function RemoveRow({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  if (disabled) return null;
  return (
    <div className="flex justify-end border-t pt-3">
      <Button
        size="sm"
        variant="ghost"
        className="h-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={onClick}
      >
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
        "h-6 rounded-full border px-2.5 text-xs transition-colors duration-150 disabled:cursor-default disabled:opacity-70",
        on
          ? "border-primary/40 bg-primary/10 text-primary"
          : "text-muted-foreground hover:border-foreground/20 hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}


/** A group header inside a section's list ("MVP · 4", "orders · 5"). */
export function GroupHeader({
  label,
  count,
  mono,
}: {
  label: string;
  count: number;
  mono?: boolean;
}) {
  return (
    <li
      role="presentation"
      className="flex h-7 items-center gap-1.5 bg-muted/40 px-3 text-[11px] font-medium tracking-wide text-muted-foreground"
    >
      <span className={cn(mono ? "font-mono normal-case" : "uppercase")}>
        {label}
      </span>
      <span className="tabular-nums">{count}</span>
    </li>
  );
}
