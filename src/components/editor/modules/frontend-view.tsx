"use client";

import {
  ArrowDown,
  ArrowUp,
  LayoutPanelTop,
  Server,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { Dialog } from "radix-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/fields";
import { endpointLabel } from "@/core/modules/backend/schema";
import type { HttpMethod } from "@/core/modules/backend/schema";
import { generatedPages, routeParams } from "@/core/modules/frontend/generate";
import type { FrontendOp } from "@/core/modules/frontend/ops";
import {
  DATA_WHEN,
  DATA_WHEN_LABEL,
  FRAMEWORK_LABEL,
  FRAMEWORKS,
} from "@/core/modules/frontend/schema";
import type { DataWhen, Page } from "@/core/modules/frontend/schema";
import type { Spec } from "@/core/spec/types";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { CommitInput } from "../inspector/controls";
import { MethodBadge } from "./backend-view";
import {
  Chip,
  closeOnEscape,
  DocPage,
  DocSection,
  ExpandRow,
  Field,
  FormButtons,
  GroupHeader,
  InlineAdd,
  ModuleEmpty,
  quietInput,
  RemoveButton,
  SettingsPopover,
  Tag,
} from "./doc-parts";
import { Sitemap } from "./frontend-sitemap";
import {
  CHANGE_CLASS,
  changeOf,
  removedItems,
  useModulePreview,
} from "./use-preview";

const run = (op: FrontendOp, label: string) => runOps([op], label);
const runAll = (ops: FrontendOp[], label: string) => runOps(ops, label);

/** "List | Sitemap" switch in the page header. */
function ViewSwitch({
  view,
  onChange,
}: {
  view: "list" | "sitemap";
  onChange: (v: "list" | "sitemap") => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="View"
      className="flex h-8 rounded-md bg-muted p-0.5 text-sm font-medium"
    >
      {(["list", "sitemap"] as const).map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={view === v}
          onClick={() => onChange(v)}
          className={cn(
            "rounded px-3 transition-colors",
            view === v
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {v === "list" ? "Pages" : "Sitemap"}
        </button>
      ))}
    </div>
  );
}

/** The page's primary action: preview the pages the generator would add, then add them. */
function GenerateDialog({
  spec,
  open,
  onOpenChange,
}: {
  spec: Spec;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(94vw,480px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-card p-5 text-card-foreground shadow-xl">
          <GenerateBody spec={spec} onClose={() => onOpenChange(false)} />
          <Dialog.Close asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close"
              className="absolute top-3 right-3"
            >
              <X />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function GenerateBody({ spec, onClose }: { spec: Spec; onClose: () => void }) {
  const hasApi = spec.backend.endpoints.length > 0;
  const hasFeatures = spec.requirements.features.some(
    (f) => f.priority === "mvp",
  );
  const [from, setFrom] = useState<"endpoints" | "features">(
    hasApi ? "endpoints" : "features",
  );
  const drafts = useMemo(() => generatedPages(spec, from), [spec, from]);

  const generate = () => {
    if (
      runAll(
        [{ op: "generatePages", from }],
        `Generate ${drafts.length} page${drafts.length === 1 ? "" : "s"}`,
      )
    )
      onClose();
  };
  const askAi = () => {
    onClose();
    void useChat
      .getState()
      .send(
        "Design the pages this app needs, with the main menu and links between pages.",
      );
  };

  return (
    <>
      <Dialog.Title className="text-base font-semibold">
        Generate pages
      </Dialog.Title>
      <Dialog.Description className="mt-1 text-sm text-muted-foreground">
        Home plus a list, detail and new page for each resource, added to the
        menu and linked. Existing routes are kept.
      </Dialog.Description>
      {hasApi && hasFeatures && (
        <div
          role="radiogroup"
          aria-label="Generate from"
          className="mt-4 flex h-8 w-fit rounded-md bg-muted p-0.5 text-sm font-medium"
        >
          {(["endpoints", "features"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={from === v}
              onClick={() => setFrom(v)}
              className={cn(
                "rounded px-3",
                from === v
                  ? "bg-background shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v === "endpoints" ? "From the API" : "From MVP features"}
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 max-h-60 overflow-y-auto rounded-lg bg-muted/40">
        {drafts.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {hasApi || hasFeatures
              ? "Every page already exists."
              : "Add endpoints or MVP features first."}
          </p>
        ) : (
          <ul className="divide-y text-sm">
            {drafts.map((d) => (
              <li key={d.route} className="flex items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {d.route}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-6 flex items-center gap-2">
        <Button variant="ghost" size="sm" className="h-8" onClick={askAi}>
          <Sparkles /> Let AI design it
        </Button>
        <div className="ml-auto flex gap-2">
          <Dialog.Close asChild>
            <Button variant="ghost" size="sm" className="h-8">
              Cancel
            </Button>
          </Dialog.Close>
          <Button
            size="sm"
            className="h-8"
            disabled={drafts.length === 0}
            onClick={generate}
          >
            <Wand2 /> Add {drafts.length || ""} page
            {drafts.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </>
  );
}

function PageRow({
  spec,
  before,
  page,
  previewing,
  readOnly,
}: {
  spec: Spec;
  before: Spec;
  page: Page;
  previewing: boolean;
  readOnly: boolean;
}) {
  const f = spec.frontend;
  const roles = spec.requirements.roles;
  const endpoints = spec.backend.endpoints;
  const inMenu = f.navigation.menu.includes(page.id);
  const pageName = (id: string) => f.pages.find((p) => p.id === id)?.name ?? id;
  const dataInputs = page.data.flatMap((d) => {
    const e = endpoints.find((x) => x.id === d.endpointId);
    return e ? [{ endpoint: endpointLabel(e), when: d.when }] : [];
  });
  const [newEndpoint, setNewEndpoint] = useState("");
  const [newComponent, setNewComponent] = useState("");
  const [parent, setParent] = useState("");
  const unused = endpoints.filter(
    (e) => !page.data.some((d) => d.endpointId === e.id),
  );
  const toggleRole = (id: string) => {
    const next = page.roles.includes(id)
      ? page.roles.filter((r) => r !== id)
      : [...page.roles, id];
    run(
      {
        op: "updatePage",
        page: page.id,
        roles: next.map((r) => roles.find((x) => x.id === r)?.name ?? r),
      },
      "Change page roles",
    );
  };
  const depth = (id: string | null): number => {
    let d = 0;
    let cur = page.components.find((c) => c.id === id);
    while (cur?.parentId && d < 10) {
      d++;
      cur = page.components.find((c) => c.id === cur!.parentId);
    }
    return d;
  };
  // Components in tree order: each parent followed by its children.
  const ordered = useMemo(() => {
    const out: typeof page.components = [];
    const visit = (parentId: string | null) => {
      for (const c of page.components.filter((x) => x.parentId === parentId)) {
        out.push(c);
        visit(c.id);
      }
    };
    visit(null);
    return out;
  }, [page.components]);

  return (
    <ExpandRow
      label={`Page ${page.name}`}
      change={changeOf(before.frontend.pages, page, previewing)}
      onRemove={
        readOnly
          ? undefined
          : () =>
              run(
                { op: "removePage", page: page.id },
                `Remove page ${page.name}`,
              )
      }
      summary={
        <>
          <span className="shrink-0 font-medium">{page.name}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-muted-foreground">
            {page.route}
          </span>
          {inMenu && <Tag className="bg-primary/10 text-primary">Menu</Tag>}
          {page.roles.length === 0 && <Tag>public</Tag>}
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <CommitInput
            value={page.name}
            disabled={readOnly}
            onCommit={(v) =>
              run({ op: "updatePage", page: page.id, name: v }, "Rename page")
            }
          />
        </Field>
        <Field label="Route">
          <CommitInput
            value={page.route}
            disabled={readOnly}
            className="font-mono"
            onCommit={(v) =>
              run({ op: "updatePage", page: page.id, route: v }, "Change route")
            }
          />
        </Field>
      </div>
      <Field label="Purpose">
        <CommitInput
          value={page.purpose}
          allowEmpty
          placeholder="What the user does here"
          disabled={readOnly}
          onCommit={(v) =>
            run(
              { op: "updatePage", page: page.id, purpose: v },
              "Describe page",
            )
          }
        />
      </Field>
      <div className="grid items-end gap-3 sm:grid-cols-2">
        <Field label="Layout">
          <Select
            value={page.layoutId ?? ""}
            disabled={readOnly}
            onChange={(e) =>
              run(
                {
                  op: "updatePage",
                  page: page.id,
                  layout: e.target.value
                    ? (f.layouts.find((l) => l.id === e.target.value)?.name ??
                      null)
                    : null,
                },
                "Change layout",
              )
            }
          >
            <option value="">None</option>
            {f.layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox
          label="In the main menu"
          className="h-8 text-sm"
          checked={inMenu}
          disabled={readOnly}
          onChange={(e) =>
            run(
              {
                op: "setMenu",
                pages: (e.target.checked
                  ? [...f.navigation.menu, page.id]
                  : f.navigation.menu.filter((id) => id !== page.id)
                ).map(pageName),
              },
              e.target.checked ? "Add to menu" : "Remove from menu",
            )
          }
        />
      </div>
      {roles.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            Who can open it (none = public)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((r) => (
              <Chip
                key={r.id}
                label={r.name}
                on={page.roles.includes(r.id)}
                disabled={readOnly}
                onClick={() => toggleRole(r.id)}
              />
            ))}
          </div>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Data</p>
        {page.data.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Loads nothing from the API.
          </p>
        )}
        <ul className="space-y-1">
          {page.data.map((d, i) => {
            const e = endpoints.find((x) => x.id === d.endpointId);
            return (
              <li
                key={d.endpointId}
                className="flex items-center gap-3 text-sm"
              >
                {e ? (
                  <MethodBadge method={e.method as HttpMethod} />
                ) : (
                  <Tag>deleted</Tag>
                )}
                <span className="min-w-0 flex-1 truncate font-mono text-[13px]">
                  {e?.path ?? "(deleted endpoint)"}
                </span>
                <Select
                  className="h-7 w-36 text-xs"
                  value={d.when}
                  aria-label="When"
                  disabled={readOnly || !e}
                  onChange={(ev) =>
                    run(
                      {
                        op: "updatePage",
                        page: page.id,
                        data: dataInputs.map((x, j) =>
                          j === i
                            ? { ...x, when: ev.target.value as DataWhen }
                            : x,
                        ),
                      },
                      "Change data timing",
                    )
                  }
                >
                  {DATA_WHEN.map((w) => (
                    <option key={w} value={w}>
                      {DATA_WHEN_LABEL[w]}
                    </option>
                  ))}
                </Select>
                <RemoveButton
                  label="Remove data"
                  disabled={readOnly}
                  onClick={() =>
                    run(
                      {
                        op: "updatePage",
                        page: page.id,
                        data: e
                          ? dataInputs.filter(
                              (x) => x.endpoint !== endpointLabel(e),
                            )
                          : dataInputs,
                      },
                      "Remove data",
                    )
                  }
                />
              </li>
            );
          })}
        </ul>
        {!readOnly && unused.length > 0 && (
          <form
            className="mt-1.5 flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (
                newEndpoint &&
                run(
                  {
                    op: "updatePage",
                    page: page.id,
                    data: [...dataInputs, { endpoint: newEndpoint }],
                  },
                  "Add data",
                )
              )
                setNewEndpoint("");
            }}
          >
            <Select
              className="h-7 font-mono text-xs"
              value={newEndpoint}
              onChange={(e) => setNewEndpoint(e.target.value)}
              aria-label="Endpoint to load"
            >
              <option value="">Choose an endpoint</option>
              {unused.map((e) => (
                <option key={e.id} value={endpointLabel(e)}>
                  {endpointLabel(e)}
                </option>
              ))}
            </Select>
            <Button
              type="submit"
              size="sm"
              variant="ghost"
              disabled={!newEndpoint}
            >
              Add
            </Button>
          </form>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">
          Components
        </p>
        {page.components.length === 0 && (
          <p className="text-sm text-muted-foreground">No components listed.</p>
        )}
        <ul className="space-y-0.5">
          {ordered.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-2 text-sm"
              style={{ paddingLeft: `${depth(c.id) * 16}px` }}
            >
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <RemoveButton
                label={`Remove ${c.name}`}
                disabled={readOnly}
                onClick={() =>
                  run(
                    { op: "removeComponent", page: page.id, component: c.id },
                    `Remove ${c.name}`,
                  )
                }
              />
            </li>
          ))}
        </ul>
        {!readOnly && (
          <form
            className="mt-1.5 flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const name = newComponent.trim();
              if (
                name &&
                run(
                  {
                    op: "addComponent",
                    page: page.id,
                    name,
                    ...(parent ? { parent } : {}),
                  },
                  `Add ${name}`,
                )
              )
                setNewComponent("");
            }}
          >
            <Input
              className="h-7 text-xs"
              value={newComponent}
              onChange={(e) => setNewComponent(e.target.value)}
              placeholder="Component name"
              aria-label="New component name"
            />
            {page.components.length > 0 && (
              <Select
                className="h-7 w-36 text-xs"
                value={parent}
                onChange={(e) => setParent(e.target.value)}
                aria-label="Inside"
              >
                <option value="">Top level</option>
                {page.components.map((c) => (
                  <option key={c.id} value={c.id}>
                    In {c.name}
                  </option>
                ))}
              </Select>
            )}
            <Button
              type="submit"
              size="sm"
              variant="ghost"
              disabled={!newComponent.trim()}
            >
              Add
            </Button>
          </form>
        )}
      </div>

      {routeParams(page.route).length > 0 &&
        !page.data.some((d) => d.when === "load") && (
          <p className="text-sm text-muted-foreground">
            This route has a parameter but loads no data for it.
          </p>
        )}
    </ExpandRow>
  );
}

function AddPageForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [route, setRoute] = useState("");
  const ok = name.trim() && route.trim();
  return (
    <form
      className="grid gap-3"
      onKeyDown={closeOnEscape(onClose)}
      onSubmit={(e) => {
        e.preventDefault();
        if (
          ok &&
          run(
            { op: "addPage", name: name.trim(), route: route.trim() },
            `Add page ${name.trim()}`,
          )
        ) {
          setName("");
          setRoute("");
        }
      }}
    >
      <Field label="Name">
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Order details"
        />
      </Field>
      <Field label="Route">
        <Input
          className="font-mono"
          value={route}
          onChange={(e) => setRoute(e.target.value)}
          placeholder="/orders/[id]"
        />
      </Field>
      <FormButtons onClose={onClose} disabled={!ok} />
    </form>
  );
}

function LinkForm({ spec, onClose }: { spec: Spec; onClose: () => void }) {
  const pages = spec.frontend.pages;
  const [from, setFrom] = useState(pages[0]?.id ?? "");
  const [to, setTo] = useState(pages[1]?.id ?? "");
  const name = (id: string) => pages.find((p) => p.id === id)?.name ?? id;
  return (
    <form
      className="grid gap-3"
      onKeyDown={closeOnEscape(onClose)}
      onSubmit={(e) => {
        e.preventDefault();
        if (from && to)
          run({ op: "addLink", from, to }, `Link ${name(from)} → ${name(to)}`);
      }}
    >
      <Field label="From">
        <Select value={from} onChange={(e) => setFrom(e.target.value)}>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="To">
        <Select value={to} onChange={(e) => setTo(e.target.value)}>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <FormButtons onClose={onClose} disabled={!from || !to || from === to} />
    </form>
  );
}

/** Framework, in the page header's settings popover. */
function FrontendSettings({
  spec,
  readOnly,
}: {
  spec: Spec;
  readOnly: boolean;
}) {
  const framework = spec.frontend.framework;
  return (
    <SettingsPopover summary={FRAMEWORK_LABEL[framework]}>
      <Field label="Framework">
        <Select
          value={framework}
          disabled={readOnly}
          onChange={(e) =>
            run(
              {
                op: "setFramework",
                framework: e.target.value as (typeof FRAMEWORKS)[number],
              },
              "Change framework",
            )
          }
        >
          {FRAMEWORKS.map((x) => (
            <option key={x} value={x}>
              {FRAMEWORK_LABEL[x]}
            </option>
          ))}
        </Select>
      </Field>
    </SettingsPopover>
  );
}

export function FrontendView() {
  const { spec, current, previewing, readOnly } = useModulePreview();
  const f = spec.frontend;
  const [manual, setManual] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [view, setView] = useState<"list" | "sitemap">("list");
  const canGenerate =
    spec.backend.endpoints.length > 0 ||
    spec.requirements.features.some((x) => x.priority === "mvp");

  // "Generate pages" from the Issues panel opens the same dialog.
  useEffect(
    () =>
      useUi.subscribe((s, prev) => {
        if (s.primaryTick !== prev.primaryTick) setGenerating(true);
      }),
    [],
  );

  const pageChange = useCallback(
    (p: Page) => changeOf(current.frontend.pages, p, previewing) ?? null,
    [current, previewing],
  );
  const pageName = (id: string) => f.pages.find((p) => p.id === id)?.name ?? id;
  const menuNames = f.navigation.menu.map(pageName);
  const removed = removedItems(current.frontend.pages, f.pages, previewing);
  const empty = f.pages.length === 0 && f.layouts.length === 0;

  const dialog = (
    <GenerateDialog
      spec={spec}
      open={generating}
      onOpenChange={setGenerating}
    />
  );
  const generateButton = (
    <Button onClick={() => setGenerating(true)}>
      <Wand2 /> Generate pages
    </Button>
  );

  if (empty && !previewing && !manual)
    return (
      <>
        <ModuleEmpty
          icon={<LayoutPanelTop />}
          text={
            canGenerate
              ? "Generate the app's pages, menu and links from your API and features."
              : "Add endpoints in the Backend step (or MVP features), then generate pages from them."
          }
          primary={
            readOnly ? null : canGenerate ? (
              generateButton
            ) : (
              <Button onClick={() => useUi.getState().setModule("backend")}>
                Go to Backend
              </Button>
            )
          }
          onManual={readOnly ? undefined : () => setManual(true)}
        />
        {dialog}
      </>
    );

  const sections = (() => {
    const map = new Map<string, Page[]>();
    for (const p of [...f.pages].sort((a, b) =>
      a.route.localeCompare(b.route),
    )) {
      const key = "/" + (p.route.split("/").find(Boolean) ?? "");
      map.set(key, [...(map.get(key) ?? []), p]);
    }
    return [...map.entries()];
  })();
  const menu = readOnly
    ? undefined
    : [
        {
          label: "Let AI design the pages",
          icon: <Sparkles />,
          onSelect: () =>
            void useChat
              .getState()
              .send(
                "Design the pages this app needs, with the main menu and links between pages.",
              ),
        },
        {
          label: "Open the Backend",
          icon: <Server />,
          onSelect: () => useUi.getState().setModule("backend"),
        },
      ];
  const settings = <FrontendSettings spec={spec} readOnly={readOnly} />;
  const summary = `${f.pages.length} page${f.pages.length === 1 ? "" : "s"} · ${f.navigation.menu.length} in the menu`;
  const header = (
    <div className="flex items-center gap-2">
      <ViewSwitch view={view} onChange={setView} />
      {!readOnly && canGenerate && generateButton}
    </div>
  );

  if (view === "sitemap")
    return (
      <div className="flex h-full flex-col">
        {dialog}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-6 pt-6 pb-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight">Frontend</h1>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {summary}
              {!readOnly &&
                " · drag from a page's right edge to link it to another page"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {settings}
            {header}
          </div>
        </header>
        <div className="min-h-0 flex-1">
          {f.pages.length ? (
            <Sitemap spec={spec} changeOf={pageChange} readOnly={readOnly} />
          ) : (
            <p className="px-6 text-sm text-muted-foreground">No pages yet.</p>
          )}
        </div>
      </div>
    );

  return (
    <DocPage
      title="Frontend"
      summary={summary}
      primary={header}
      settings={settings}
      menu={menu}
    >
      {dialog}

      <DocSection
        title="Pages"
        count={f.pages.length}
        isEmpty={f.pages.length === 0 && removed.length === 0}
        emptyHint="No pages yet."
        add={
          readOnly
            ? undefined
            : {
                label: "Add page",
                render: (close) => <AddPageForm onClose={close} />,
              }
        }
      >
        <ul className="divide-y">
          {sections.flatMap(([section, pages]) => [
            ...(sections.length > 1
              ? [
                  <GroupHeader
                    key={`group-${section}`}
                    label={section}
                    count={pages.length}
                    mono
                  />,
                ]
              : []),
            ...pages.map((p) => (
              <PageRow
                key={p.id}
                spec={spec}
                before={current}
                page={p}
                previewing={previewing}
                readOnly={readOnly}
              />
            )),
          ])}
          {removed.map((p) => (
            <li
              key={p.id}
              className={cn("px-3 py-2.5 pl-10 text-sm", CHANGE_CLASS.removed)}
            >
              {p.name}{" "}
              <span className="font-mono text-muted-foreground">{p.route}</span>
            </li>
          ))}
        </ul>
      </DocSection>

      <DocSection
        title="Main menu"
        count={f.navigation.menu.length}
        isEmpty={f.navigation.menu.length === 0}
        emptyHint={
          f.pages.length
            ? "The menu is empty. Tick “In the main menu” on a page to add it."
            : "Add pages first."
        }
      >
        <ol className="divide-y">
          {f.navigation.menu.map((id, i) => {
            const move = (to: number) => {
              const next = [...menuNames];
              const [item] = next.splice(i, 1);
              next.splice(to, 0, item!);
              run({ op: "setMenu", pages: next }, "Reorder the menu");
            };
            return (
              <li
                key={id}
                className="flex items-center gap-3 px-3 py-1.5 pl-4 text-sm"
              >
                <span className="w-5 text-muted-foreground tabular-nums">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">{pageName(id)}</span>
                {!readOnly && (
                  <span className="flex gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${pageName(id)} up`}
                      disabled={i === 0}
                      onClick={() => move(i - 1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${pageName(id)} down`}
                      disabled={i === f.navigation.menu.length - 1}
                      onClick={() => move(i + 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <RemoveButton
                      label={`Remove ${pageName(id)} from the menu`}
                      onClick={() =>
                        run(
                          {
                            op: "setMenu",
                            pages: menuNames.filter((_, j) => j !== i),
                          },
                          "Remove from menu",
                        )
                      }
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </DocSection>

      <DocSection
        title="Links"
        count={f.navigation.links.length}
        isEmpty={f.navigation.links.length === 0}
        emptyHint={
          f.pages.length > 1
            ? "No links between pages."
            : "Links connect pages once there are two or more."
        }
        add={
          readOnly || f.pages.length < 2
            ? undefined
            : {
                label: "Add link",
                render: (close) => <LinkForm spec={spec} onClose={close} />,
              }
        }
      >
        <ul className="divide-y">
          {f.navigation.links.map((l) => (
            <li
              key={l.id}
              className="flex items-center gap-3 px-3 py-1.5 pl-4 text-sm"
            >
              <span className="min-w-0 flex-1 truncate">
                {pageName(l.from)}{" "}
                <span className="text-muted-foreground">→</span>{" "}
                {pageName(l.to)}
                {l.label && (
                  <span className="text-muted-foreground"> · {l.label}</span>
                )}
              </span>
              <RemoveButton
                label={`Remove link ${pageName(l.from)} → ${pageName(l.to)}`}
                disabled={readOnly}
                onClick={() =>
                  run(
                    { op: "removeLink", from: l.from, to: l.to },
                    "Remove link",
                  )
                }
              />
            </li>
          ))}
        </ul>
      </DocSection>

      <DocSection
        title="Layouts"
        count={f.layouts.length}
        isEmpty={f.layouts.length === 0}
        emptyHint="Shared frames for pages, like an app shell with the menu."
        add={
          readOnly
            ? undefined
            : {
                label: "Add layout",
                render: (close) => (
                  <InlineAdd
                    placeholder="Layout name"
                    label="New layout name"
                    onClose={close}
                    onAdd={(name) =>
                      run({ op: "addLayout", name }, `Add layout ${name}`)
                    }
                  />
                ),
              }
        }
      >
        <ul className="divide-y">
          {f.layouts.map((l) => (
            <li
              key={l.id}
              className="grid grid-cols-1 items-center gap-2 px-3 py-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_1.75rem]"
            >
              <CommitInput
                value={l.name}
                aria-label="Layout name"
                disabled={readOnly}
                className={cn("font-medium", quietInput)}
                onCommit={(v) =>
                  run(
                    { op: "updateLayout", layout: l.id, name: v },
                    "Rename layout",
                  )
                }
              />
              <CommitInput
                value={l.description}
                allowEmpty
                aria-label={`${l.name} description`}
                placeholder="What it contains"
                disabled={readOnly}
                className={cn(
                  "text-muted-foreground focus-visible:text-foreground",
                  quietInput,
                )}
                onCommit={(v) =>
                  run(
                    { op: "updateLayout", layout: l.id, description: v },
                    "Describe layout",
                  )
                }
              />
              <RemoveButton
                label={`Remove layout ${l.name}`}
                disabled={readOnly}
                onClick={() =>
                  run(
                    { op: "removeLayout", layout: l.id },
                    `Remove layout ${l.name}`,
                  )
                }
              />
            </li>
          ))}
        </ul>
      </DocSection>
    </DocPage>
  );
}
