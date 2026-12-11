"use client";

import { Database, Plus, Server, Sparkles, Wand2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/fields";
import type { BackendOp } from "@/core/modules/backend/ops";
import { CRUD_LABEL } from "@/core/modules/backend/crud";
import {
  AUTH_LABEL,
  AUTH_STRATEGIES,
  CRUD_ACTIONS,
  FIELD_TYPES,
  HTTP_METHODS,
  JOB_TRIGGERS,
  OAUTH_PROVIDERS,
  STACK_LABEL,
  STACKS,
} from "@/core/modules/backend/schema";
import type {
  CrudAction,
  Endpoint,
  Field as ApiField,
  HttpMethod,
  JobTrigger,
} from "@/core/modules/backend/schema";
import { junctionInfo } from "@/core/schema/cardinality";
import type { Spec } from "@/core/spec/types";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { CommitInput } from "../inspector/controls";
import {
  Chip,
  closeOnEscape,
  copyName,
  DocPage,
  DocSection,
  ExpandRow,
  Field,
  FormButtons,
  GroupHeader,
  InlineAdd,
  LinkButton,
  ModuleEmpty,
  quietInput,
  RemoveButton,
  SettingsPopover,
  Tag,
} from "./doc-parts";
import {
  CHANGE_CLASS,
  changeOf,
  removedItems,
  useModulePreview,
} from "./use-preview";

const run = (op: BackendOp, label: string) => runOps([op], label);

/** Method badges: GET green, POST blue, PUT violet, PATCH amber, DELETE red (method tokens, used nowhere else). */
const METHOD_CLASS: Record<HttpMethod, string> = {
  GET: "bg-method-get/10 text-method-get",
  POST: "bg-method-post/10 text-method-post",
  PUT: "bg-method-put/10 text-method-put",
  PATCH: "bg-method-patch/10 text-method-patch",
  DELETE: "bg-method-delete/10 text-method-delete",
};

export function MethodBadge({ method }: { method: HttpMethod }) {
  return (
    <span
      className={cn(
        "w-[52px] shrink-0 rounded-[5px] py-0.5 text-center font-mono text-[11px] font-semibold tracking-tight",
        METHOD_CLASS[method],
      )}
    >
      {method}
    </span>
  );
}

const TRIGGER_LABEL: Record<JobTrigger, string> = {
  schedule: "Schedule (cron)",
  event: "Event",
  manual: "Manual",
};

/** Valid starting values when an existing job switches trigger (the validator needs one). */
const TRIGGER_DEFAULT: Record<JobTrigger, string> = {
  schedule: "0 0 * * *",
  event: "event.name",
  manual: "",
};

/** Tables that get their own endpoints (junction tables are reached through their parents). */
const entityTables = (spec: Spec) =>
  spec.database.tables.filter((t) => !junctionInfo(spec.database, t));

/** A stored field back to op input ("table.column" for mapped fields; dangling sources are dropped). */
function fieldInput(spec: Spec, f: ApiField) {
  const t =
    f.source && spec.database.tables.find((x) => x.id === f.source!.tableId);
  const c = t && t.columns.find((x) => x.id === f.source!.columnId);
  return {
    name: f.name,
    type: f.type,
    required: f.required,
    list: f.list,
    ...(t && c ? { from: `${t.name}.${c.name}` } : {}),
  };
}

function FieldsEditor({
  spec,
  endpoint,
  kind,
  readOnly,
}: {
  spec: Spec;
  endpoint: Endpoint;
  kind: "request" | "response";
  readOnly: boolean;
}) {
  const list = endpoint[kind];
  const [name, setName] = useState("");
  const update = (next: ReturnType<typeof fieldInput>[], label: string) =>
    run({ op: "updateEndpoint", endpoint: endpoint.id, [kind]: next }, label);
  const inputs = list.map((f) => fieldInput(spec, f));

  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">
        {kind === "request" ? "Request body" : "Response"}
      </p>
      {list.length === 0 && (
        <p className="text-sm text-muted-foreground">No fields.</p>
      )}
      <ul className="space-y-1">
        {list.map((f, i) => (
          <li
            key={`${f.name}-${i}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
          >
            <span className="min-w-24 font-mono text-[13px]">{f.name}</span>
            <Select
              className="h-7 w-24 text-xs"
              value={f.type}
              aria-label={`${f.name} type`}
              disabled={readOnly}
              onChange={(e) =>
                update(
                  inputs.map((x, j) =>
                    j === i
                      ? { ...x, type: e.target.value as ApiField["type"] }
                      : x,
                  ),
                  "Change field type",
                )
              }
            >
              {FIELD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
            <Checkbox
              label="required"
              checked={f.required}
              disabled={readOnly}
              onChange={(e) =>
                update(
                  inputs.map((x, j) =>
                    j === i ? { ...x, required: e.target.checked } : x,
                  ),
                  "Change field",
                )
              }
            />
            <Checkbox
              label="list"
              checked={f.list}
              disabled={readOnly}
              onChange={(e) =>
                update(
                  inputs.map((x, j) =>
                    j === i ? { ...x, list: e.target.checked } : x,
                  ),
                  "Change field",
                )
              }
            />
            {inputs[i]!.from && (
              <span className="font-mono text-xs text-muted-foreground">
                ← {inputs[i]!.from}
              </span>
            )}
            <span className="ml-auto">
              <RemoveButton
                label={`Remove field ${f.name}`}
                disabled={readOnly}
                onClick={() =>
                  update(
                    inputs.filter((_, j) => j !== i),
                    "Remove field",
                  )
                }
              />
            </span>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <form
          className="mt-1.5 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (
              n &&
              update(
                [
                  ...inputs,
                  { name: n, type: "string", required: false, list: false },
                ],
                "Add field",
              )
            )
              setName("");
          }}
        >
          <Input
            className="h-7 font-mono text-xs"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="field_name"
            aria-label={`New ${kind} field`}
          />
          <Button
            type="submit"
            size="sm"
            variant="ghost"
            disabled={!name.trim()}
          >
            <Plus /> Field
          </Button>
        </form>
      )}
    </div>
  );
}

function EndpointRow({
  spec,
  before,
  endpoint,
  previewing,
  readOnly,
}: {
  spec: Spec;
  before: Spec;
  endpoint: Endpoint;
  previewing: boolean;
  readOnly: boolean;
}) {
  const roles = spec.requirements.roles;
  const tables = spec.database.tables;
  const roleNames = endpoint.roles
    .map((id) => roles.find((r) => r.id === id)?.name)
    .filter(Boolean)
    .join(", ");
  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  return (
    <ExpandRow
      label={`${endpoint.method} ${endpoint.path}`}
      change={changeOf(before.backend.endpoints, endpoint, previewing)}
      onRemove={
        readOnly
          ? undefined
          : () =>
              run(
                { op: "removeEndpoint", endpoint: endpoint.id },
                `Remove ${endpoint.method} ${endpoint.path}`,
              )
      }
      summary={
        <>
          <MethodBadge method={endpoint.method} />
          <span
            className="min-w-0 shrink truncate font-mono text-[13px]"
            title={endpoint.path}
          >
            {endpoint.path}
          </span>
          <span className="hidden min-w-0 flex-1 truncate text-muted-foreground md:block">
            {endpoint.summary}
          </span>
          <span className="flex-1 md:hidden" />
          {roleNames && (
            <span
              className="hidden max-w-40 shrink-0 truncate text-xs text-muted-foreground lg:inline"
              title={`Roles: ${roleNames}`}
            >
              {roleNames}
            </span>
          )}
          {!endpoint.authRequired && <Tag>public</Tag>}
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
        <Field label="Method">
          <Select
            value={endpoint.method}
            disabled={readOnly}
            onChange={(e) =>
              run(
                {
                  op: "updateEndpoint",
                  endpoint: endpoint.id,
                  method: e.target.value as HttpMethod,
                },
                "Change method",
              )
            }
          >
            {HTTP_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Path">
          <CommitInput
            value={endpoint.path}
            disabled={readOnly}
            className="font-mono"
            onCommit={(v) =>
              run(
                { op: "updateEndpoint", endpoint: endpoint.id, path: v },
                "Change path",
              )
            }
          />
        </Field>
      </div>
      <Field label="Summary">
        <CommitInput
          value={endpoint.summary}
          allowEmpty
          placeholder="What it does"
          disabled={readOnly}
          onCommit={(v) =>
            run(
              { op: "updateEndpoint", endpoint: endpoint.id, summary: v },
              "Change summary",
            )
          }
        />
      </Field>
      <Checkbox
        label="Requires sign-in"
        className="text-sm"
        checked={endpoint.authRequired}
        disabled={readOnly}
        onChange={(e) =>
          run(
            {
              op: "updateEndpoint",
              endpoint: endpoint.id,
              authRequired: e.target.checked,
            },
            "Change endpoint auth",
          )
        }
      />
      {roles.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            Allowed roles (none = any signed-in user)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((r) => (
              <Chip
                key={r.id}
                label={r.name}
                on={endpoint.roles.includes(r.id)}
                disabled={readOnly}
                onClick={() =>
                  run(
                    {
                      op: "updateEndpoint",
                      endpoint: endpoint.id,
                      roles: toggle(endpoint.roles, r.id),
                    },
                    "Change endpoint roles",
                  )
                }
              />
            ))}
          </div>
        </div>
      )}
      {tables.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            Tables
          </p>
          <div className="flex flex-wrap gap-1.5">
            {tables.map((t) => (
              <Chip
                key={t.id}
                label={t.name}
                on={endpoint.tables.includes(t.id)}
                disabled={readOnly}
                onClick={() =>
                  run(
                    {
                      op: "updateEndpoint",
                      endpoint: endpoint.id,
                      tables: toggle(endpoint.tables, t.id),
                    },
                    "Change endpoint tables",
                  )
                }
              />
            ))}
          </div>
        </div>
      )}
      <div className="grid gap-4">
        <FieldsEditor
          spec={spec}
          endpoint={endpoint}
          kind="request"
          readOnly={readOnly}
        />
        <FieldsEditor
          spec={spec}
          endpoint={endpoint}
          kind="response"
          readOnly={readOnly}
        />
      </div>
    </ExpandRow>
  );
}

/** The page's primary action: CRUD endpoints for the chosen tables, in a small dialog. */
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

/** Mounted each time the dialog opens: the tables without endpoints start ticked. */
function GenerateBody({ spec, onClose }: { spec: Spec; onClose: () => void }) {
  const tables = entityTables(spec);
  const covered = new Set(spec.backend.endpoints.flatMap((e) => e.tables));
  const [picked, setPicked] = useState<string[]>(() =>
    tables.filter((t) => !covered.has(t.id)).map((t) => t.name),
  );
  const [actions, setActions] = useState<CrudAction[]>([...CRUD_ACTIONS]);
  const onOpenChange = (open: boolean) => !open && onClose();

  const generate = () => {
    const ops: BackendOp[] = picked.map((table) => ({
      op: "generateCrud",
      table,
      actions,
    }));
    if (
      runOps(
        ops,
        picked.length === 1
          ? `Generate endpoints for ${picked[0]}`
          : `Generate endpoints for ${picked.length} tables`,
      )
    )
      onOpenChange(false);
  };
  const askAi = () => {
    onOpenChange(false);
    void useChat
      .getState()
      .send(
        "Design the API endpoints this app needs, with sensible roles and permissions.",
      );
  };

  return (
    <>
      <Dialog.Title className="text-base font-semibold">
        Generate endpoints
      </Dialog.Title>
      <Dialog.Description className="mt-1 text-sm text-muted-foreground">
        REST endpoints for each table, linked to its columns. Routes that
        already exist are kept.
      </Dialog.Description>

      {tables.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          There are no tables yet.{" "}
          <LinkButton
            onClick={() => {
              onOpenChange(false);
              useUi.getState().setModule("database");
            }}
          >
            Go to Database
          </LinkButton>
        </p>
      ) : (
        <>
          <fieldset className="mt-4">
            <legend className="mb-2 flex w-full items-center text-xs font-medium text-muted-foreground">
              Tables
              <button
                type="button"
                className="ml-auto font-medium text-primary hover:underline"
                onClick={() =>
                  setPicked(
                    picked.length === tables.length
                      ? []
                      : tables.map((t) => t.name),
                  )
                }
              >
                {picked.length === tables.length ? "Clear" : "Select all"}
              </button>
            </legend>
            <div className="grid max-h-56 grid-cols-2 gap-x-4 gap-y-2 overflow-y-auto">
              {tables.map((t) => (
                <Checkbox
                  key={t.id}
                  className="font-mono text-[13px]"
                  label={covered.has(t.id) ? `${t.name} ✓` : t.name}
                  checked={picked.includes(t.name)}
                  onChange={(e) =>
                    setPicked(
                      e.target.checked
                        ? [...picked, t.name]
                        : picked.filter((x) => x !== t.name),
                    )
                  }
                />
              ))}
            </div>
          </fieldset>
          <fieldset className="mt-4">
            <legend className="mb-2 text-xs font-medium text-muted-foreground">
              Actions
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {CRUD_ACTIONS.map((a) => (
                <Checkbox
                  key={a}
                  className="text-sm"
                  label={CRUD_LABEL[a]}
                  checked={actions.includes(a)}
                  onChange={(e) =>
                    setActions(
                      e.target.checked
                        ? [...actions, a]
                        : actions.filter((x) => x !== a),
                    )
                  }
                />
              ))}
            </div>
          </fieldset>
        </>
      )}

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
            disabled={picked.length === 0 || actions.length === 0}
            onClick={generate}
          >
            <Wand2 /> Generate
          </Button>
        </div>
      </div>
    </>
  );
}

function AddEndpointForm({ onClose }: { onClose: () => void }) {
  const [method, setMethod] = useState<HttpMethod>("GET");
  const [path, setPath] = useState("");
  return (
    <form
      className="grid gap-3"
      onKeyDown={closeOnEscape(onClose)}
      onSubmit={(e) => {
        e.preventDefault();
        if (
          path.trim() &&
          run(
            { op: "addEndpoint", method, path: path.trim() },
            `Add ${method} ${path.trim()}`,
          )
        )
          setPath("");
      }}
    >
      <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
        <Field label="Method">
          <Select
            value={method}
            onChange={(e) => setMethod(e.target.value as HttpMethod)}
          >
            {HTTP_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Path">
          <Input
            autoFocus
            className="font-mono"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="/api/resource"
          />
        </Field>
      </div>
      <FormButtons onClose={onClose} disabled={!path.trim()} />
    </form>
  );
}

/** Stack and auth, in the page header's settings popover. */
function BackendSettings({
  spec,
  readOnly,
}: {
  spec: Spec;
  readOnly: boolean;
}) {
  const b = spec.backend;
  return (
    <SettingsPopover
      summary={`${STACK_LABEL[b.stack]} · ${AUTH_LABEL[b.auth.strategy]}`}
    >
      {
        <>
          <Field label="Stack">
            <Select
              value={b.stack}
              disabled={readOnly}
              onChange={(e) =>
                run(
                  {
                    op: "setStack",
                    stack: e.target.value as (typeof STACKS)[number],
                  },
                  "Change stack",
                )
              }
            >
              {STACKS.map((s) => (
                <option key={s} value={s}>
                  {STACK_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Authentication">
            <Select
              value={b.auth.strategy}
              disabled={readOnly}
              onChange={(e) => {
                const strategy = e.target
                  .value as (typeof AUTH_STRATEGIES)[number];
                run(
                  strategy === "oauth"
                    ? {
                        op: "setAuth",
                        strategy,
                        providers: b.auth.providers.length
                          ? b.auth.providers
                          : ["google"],
                      }
                    : { op: "setAuth", strategy },
                  "Change authentication",
                );
              }}
            >
              {AUTH_STRATEGIES.map((s) => (
                <option key={s} value={s}>
                  {AUTH_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          {b.auth.strategy === "oauth" && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                Sign-in providers
              </p>
              <div className="flex flex-wrap gap-1.5">
                {OAUTH_PROVIDERS.map((p) => (
                  <Chip
                    key={p}
                    label={p}
                    on={b.auth.providers.includes(p)}
                    disabled={readOnly}
                    onClick={() =>
                      run(
                        {
                          op: "setAuth",
                          providers: b.auth.providers.includes(p)
                            ? b.auth.providers.filter((x) => x !== p)
                            : [...b.auth.providers, p],
                        },
                        "Change OAuth providers",
                      )
                    }
                  />
                ))}
              </div>
            </div>
          )}
        </>
      }
    </SettingsPopover>
  );
}

function PermissionMatrix({
  spec,
  resources,
  readOnly,
}: {
  spec: Spec;
  resources: string[];
  readOnly: boolean;
}) {
  const b = spec.backend;
  const roles = spec.requirements.roles;
  const actionsOf = (roleId: string, resource: string) =>
    b.permissions.find((p) => p.roleId === roleId && p.resource === resource)
      ?.actions ?? [];

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="px-4 pt-3 pb-1 text-left font-medium">Resource</th>
            {roles.map((r) => (
              <th
                key={r.id}
                className="px-2 pt-3 pb-1 text-center font-medium"
                colSpan={4}
              >
                {r.name}
              </th>
            ))}
          </tr>
          <tr className="text-[11px] text-muted-foreground">
            <th />
            {roles.map((r) =>
              CRUD_ACTIONS.map((a, i) => (
                <th
                  key={`${r.id}-${a}`}
                  className={cn("px-1 pb-2 font-normal", i === 0 && "pl-3")}
                  title={CRUD_LABEL[a]}
                >
                  {CRUD_LABEL[a][0]}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {resources.map((res) => (
            <tr key={res} className="border-t">
              <td className="px-4 py-2 font-mono text-[13px]">{res}</td>
              {roles.map((r) => {
                const current = actionsOf(r.id, res);
                return CRUD_ACTIONS.map((a, i) => (
                  <td
                    key={`${r.id}-${a}`}
                    className={cn("px-1 py-2 text-center", i === 0 && "pl-3")}
                  >
                    <input
                      type="checkbox"
                      className="size-3.5 accent-[var(--primary)]"
                      checked={current.includes(a)}
                      disabled={readOnly}
                      aria-label={`${r.name} can ${a} ${res}`}
                      onChange={(e) =>
                        run(
                          {
                            op: "setPermission",
                            role: r.id,
                            resource: res,
                            actions: e.target.checked
                              ? [...current, a]
                              : current.filter((x) => x !== a),
                          },
                          `Change ${r.name} permissions`,
                        )
                      }
                    />
                  </td>
                ));
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function JobForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<JobTrigger>("schedule");
  const [schedule, setSchedule] = useState("");
  const needsValue = trigger !== "manual";
  return (
    <form
      className="grid gap-3"
      onKeyDown={closeOnEscape(onClose)}
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || (needsValue && !schedule.trim())) return;
        if (
          run(
            {
              op: "addJob",
              name: name.trim(),
              trigger,
              schedule: schedule.trim(),
            },
            `Add job ${name.trim()}`,
          )
        ) {
          setName("");
          setSchedule("");
        }
      }}
    >
      <Field label="Name">
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Send weekly digest"
        />
      </Field>
      <Field label="Trigger">
        <Select
          value={trigger}
          onChange={(e) => {
            setTrigger(e.target.value as JobTrigger);
            setSchedule("");
          }}
        >
          {JOB_TRIGGERS.map((t) => (
            <option key={t} value={t}>
              {TRIGGER_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={trigger === "event" ? "Event" : "Schedule"}>
        <Input
          className="font-mono"
          value={schedule}
          disabled={!needsValue}
          onChange={(e) => setSchedule(e.target.value)}
          placeholder={
            trigger === "schedule"
              ? "0 9 * * 1"
              : trigger === "event"
                ? "order.created"
                : "Runs on demand"
          }
        />
      </Field>
      <FormButtons
        onClose={onClose}
        disabled={!name.trim() || (needsValue && !schedule.trim())}
      />
    </form>
  );
}

export function BackendView() {
  const { spec, current, previewing, readOnly } = useModulePreview();
  const b = spec.backend;
  const [manual, setManual] = useState(false);
  const [generating, setGenerating] = useState(false);
  const tables = entityTables(spec);
  const roles = spec.requirements.roles;

  // "Generate endpoints" from the Issues panel opens the same dialog.
  useEffect(
    () =>
      useUi.subscribe((s, prev) => {
        if (s.primaryTick !== prev.primaryTick) setGenerating(true);
      }),
    [],
  );

  const groups = useMemo(() => {
    const map = new Map<string, Endpoint[]>();
    for (const e of b.endpoints)
      map.set(e.resource, [...(map.get(e.resource) ?? []), e]);
    return [...map.entries()].sort(([a], [z]) => a.localeCompare(z));
  }, [b.endpoints]);
  const resources = useMemo(
    () =>
      [
        ...new Set([
          ...b.endpoints.map((e) => e.resource),
          ...b.permissions.map((p) => p.resource),
        ]),
      ].sort(),
    [b.endpoints, b.permissions],
  );
  const removed = removedItems(
    current.backend.endpoints,
    b.endpoints,
    previewing,
  );
  const empty =
    b.endpoints.length === 0 && b.jobs.length === 0 && b.envVars.length === 0;

  const dialog = (
    <GenerateDialog
      spec={spec}
      open={generating}
      onOpenChange={setGenerating}
    />
  );
  const generateButton = (
    <Button onClick={() => setGenerating(true)}>
      <Wand2 /> Generate endpoints
    </Button>
  );

  if (empty && !previewing && !manual)
    return (
      <>
        <ModuleEmpty
          icon={<Server />}
          text={
            tables.length
              ? `Generate REST endpoints from your ${tables.length} table${tables.length === 1 ? "" : "s"}.`
              : "Add tables in the Database step, then generate endpoints from them."
          }
          primary={
            readOnly ? null : tables.length ? (
              generateButton
            ) : (
              <Button onClick={() => useUi.getState().setModule("database")}>
                Go to Database
              </Button>
            )
          }
          onManual={readOnly ? undefined : () => setManual(true)}
        />
        {dialog}
      </>
    );

  return (
    <DocPage
      title="Backend"
      summary={`${b.endpoints.length} endpoint${b.endpoints.length === 1 ? "" : "s"} · ${groups.length} resource${groups.length === 1 ? "" : "s"}`}
      primary={!readOnly && tables.length > 0 ? generateButton : undefined}
      settings={<BackendSettings spec={spec} readOnly={readOnly} />}
      menu={
        readOnly
          ? undefined
          : [
              {
                label: "Let AI design the API",
                icon: <Sparkles />,
                onSelect: () =>
                  void useChat
                    .getState()
                    .send(
                      "Design the API endpoints this app needs, with sensible roles and permissions.",
                    ),
              },
              {
                label: "Open the Database",
                icon: <Database />,
                onSelect: () => useUi.getState().setModule("database"),
              },
            ]
      }
    >
      {dialog}

      <DocSection
        title="Endpoints"
        count={b.endpoints.length}
        isEmpty={b.endpoints.length === 0 && removed.length === 0}
        emptyHint="No endpoints yet."
        add={
          readOnly
            ? undefined
            : {
                label: "Add endpoint",
                render: (close) => <AddEndpointForm onClose={close} />,
              }
        }
      >
        <ul className="divide-y">
          {groups.flatMap(([resource, endpoints]) => [
            <GroupHeader
              key={`group-${resource}`}
              label={resource}
              count={endpoints.length}
              mono
            />,
            ...endpoints.map((e) => (
              <EndpointRow
                key={e.id}
                spec={spec}
                before={current}
                endpoint={e}
                previewing={previewing}
                readOnly={readOnly}
              />
            )),
          ])}
          {removed.map((e) => (
            <li
              key={e.id}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 pl-10 text-sm",
                CHANGE_CLASS.removed,
              )}
            >
              <MethodBadge method={e.method} />
              <span className="font-mono text-[13px]">{e.path}</span>
            </li>
          ))}
        </ul>
      </DocSection>

      <DocSection
        title="Permissions"
        isEmpty={roles.length === 0 || resources.length === 0}
        emptyHint={
          roles.length === 0 ? (
            <>
              Permissions need roles.{" "}
              <LinkButton
                onClick={() => useUi.getState().setModule("requirements")}
              >
                Add roles in Requirements
              </LinkButton>
            </>
          ) : (
            "Each resource gets a row once there are endpoints."
          )
        }
      >
        <PermissionMatrix
          spec={spec}
          resources={resources}
          readOnly={readOnly}
        />
      </DocSection>

      <DocSection
        title="Background jobs"
        count={b.jobs.length}
        isEmpty={b.jobs.length === 0 && !previewing}
        emptyHint="No scheduled or event jobs."
        add={
          readOnly
            ? undefined
            : {
                label: "Add job",
                render: (close) => <JobForm onClose={close} />,
              }
        }
      >
        <ul className="divide-y">
          {b.jobs.map((j) => (
            <ExpandRow
              key={j.id}
              label={`Job ${j.name}`}
              change={changeOf(current.backend.jobs, j, previewing)}
              onRemove={
                readOnly
                  ? undefined
                  : () =>
                      run(
                        { op: "removeJob", job: j.id },
                        `Remove job ${j.name}`,
                      )
              }
              onDuplicate={
                readOnly
                  ? undefined
                  : () =>
                      run(
                        {
                          op: "addJob",
                          name: copyName(
                            j.name,
                            b.jobs.map((x) => x.name),
                          ),
                          trigger: j.trigger,
                          schedule: j.schedule,
                        },
                        `Duplicate job ${j.name}`,
                      )
              }
              summary={
                <>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {j.name}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {j.trigger === "manual" ? "manual" : j.schedule}
                  </span>
                </>
              }
            >
              <div className="grid gap-3">
                <Field label="Name">
                  <CommitInput
                    value={j.name}
                    disabled={readOnly}
                    onCommit={(v) =>
                      run({ op: "updateJob", job: j.id, name: v }, "Rename job")
                    }
                  />
                </Field>
                <Field label="Trigger">
                  <Select
                    value={j.trigger}
                    disabled={readOnly}
                    onChange={(e) => {
                      const trigger = e.target.value as JobTrigger;
                      run(
                        {
                          op: "updateJob",
                          job: j.id,
                          trigger,
                          schedule: TRIGGER_DEFAULT[trigger],
                        },
                        "Change job trigger",
                      );
                    }}
                  >
                    {JOB_TRIGGERS.map((t) => (
                      <option key={t} value={t}>
                        {TRIGGER_LABEL[t]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={j.trigger === "event" ? "Event" : "Schedule"}>
                  <CommitInput
                    value={j.schedule}
                    allowEmpty
                    disabled={readOnly || j.trigger === "manual"}
                    className="font-mono"
                    onCommit={(v) =>
                      run(
                        { op: "updateJob", job: j.id, schedule: v },
                        "Change job schedule",
                      )
                    }
                  />
                </Field>
              </div>
            </ExpandRow>
          ))}
        </ul>
      </DocSection>

      <DocSection
        title="Environment variables"
        count={b.envVars.length}
        isEmpty={b.envVars.length === 0 && !previewing}
        emptyHint="Settings the server reads at runtime. Secret values never go in the repository."
        add={
          readOnly
            ? undefined
            : {
                label: "Add variable",
                render: (close) => (
                  <InlineAdd
                    mono
                    placeholder="VARIABLE_NAME"
                    label="New env var name"
                    onClose={close}
                    onAdd={(n) =>
                      run(
                        {
                          op: "addEnvVar",
                          name: n.toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
                        },
                        `Add ${n}`,
                      )
                    }
                  />
                ),
              }
        }
      >
        <ul className="divide-y">
          {b.envVars.map((v) => {
            const change = changeOf(current.backend.envVars, v, previewing);
            return (
              <li
                key={v.id}
                className={cn(
                  "grid grid-cols-1 items-center gap-2 px-3 py-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_5.5rem_1.75rem]",
                  change && CHANGE_CLASS[change],
                )}
              >
                <CommitInput
                  value={v.name}
                  aria-label="Env var name"
                  disabled={readOnly}
                  className={cn("font-mono text-[13px]", quietInput)}
                  onCommit={(n) =>
                    run(
                      {
                        op: "updateEnvVar",
                        envVar: v.id,
                        name: n.toUpperCase(),
                      },
                      "Rename env var",
                    )
                  }
                />
                <CommitInput
                  value={v.description}
                  allowEmpty
                  aria-label={`${v.name} description`}
                  placeholder="What it is for"
                  disabled={readOnly}
                  className={cn(
                    "text-muted-foreground focus-visible:text-foreground",
                    quietInput,
                  )}
                  onCommit={(d) =>
                    run(
                      { op: "updateEnvVar", envVar: v.id, description: d },
                      "Describe env var",
                    )
                  }
                />
                <Checkbox
                  label="Secret"
                  className="text-sm"
                  checked={v.secret}
                  disabled={readOnly}
                  onChange={(e) =>
                    run(
                      {
                        op: "updateEnvVar",
                        envVar: v.id,
                        secret: e.target.checked,
                      },
                      "Change env var",
                    )
                  }
                />
                <RemoveButton
                  label={`Remove ${v.name}`}
                  disabled={readOnly}
                  onClick={() =>
                    run(
                      { op: "removeEnvVar", envVar: v.id },
                      `Remove ${v.name}`,
                    )
                  }
                />
              </li>
            );
          })}
        </ul>
      </DocSection>
    </DocPage>
  );
}
