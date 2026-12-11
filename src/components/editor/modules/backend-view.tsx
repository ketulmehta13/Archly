"use client";

import { ChevronRight, Plus, Server, Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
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
import type { CrudAction, Endpoint, Field, HttpMethod, JobTrigger } from "@/core/modules/backend/schema";
import { junctionInfo } from "@/core/schema/cardinality";
import type { Spec } from "@/core/spec/types";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { CommitInput } from "../inspector/controls";
import { AddRow, Chip, DocSection, PreviewBanner, RemoveButton } from "./doc-parts";
import { CHANGE_CLASS, changeOf, removedItems, useModulePreview } from "./use-preview";

const run = (op: BackendOp, label: string) => runOps([op], label);

/** Method badges use the existing change colours: reads green, writes amber, deletes red. */
const METHOD_CLASS: Record<HttpMethod, string> = {
  GET: "bg-added/15 text-added",
  POST: "bg-primary/15 text-primary",
  PUT: "bg-modified/15 text-modified",
  PATCH: "bg-modified/15 text-modified",
  DELETE: "bg-removed/15 text-removed",
};

export function MethodBadge({ method }: { method: HttpMethod }) {
  return (
    <span className={cn("w-14 shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-[10px] font-semibold", METHOD_CLASS[method])}>
      {method}
    </span>
  );
}

const TRIGGER_LABEL: Record<JobTrigger, string> = { schedule: "Schedule (cron)", event: "Event", manual: "Manual" };

/** A stored field back to op input ("table.column" for mapped fields; dangling sources are dropped). */
function fieldInput(spec: Spec, f: Field) {
  const t = f.source && spec.database.tables.find((x) => x.id === f.source!.tableId);
  const c = t && t.columns.find((x) => x.id === f.source!.columnId);
  return { name: f.name, type: f.type, required: f.required, list: f.list, ...(t && c ? { from: `${t.name}.${c.name}` } : {}) };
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
    <div>
      <p className="mb-1 text-[11px] font-medium text-muted-foreground">{kind === "request" ? "Request" : "Response"}</p>
      {list.length === 0 && <p className="text-xs text-muted-foreground">No fields.</p>}
      <ul className="space-y-1">
        {list.map((f, i) => (
          <li key={`${f.name}-${i}`} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="min-w-24 font-mono">{f.name}</span>
            <Select
              className="h-7 w-28 text-xs"
              value={f.type}
              aria-label={`${f.name} type`}
              disabled={readOnly}
              onChange={(e) =>
                update(
                  inputs.map((x, j) => (j === i ? { ...x, type: e.target.value as Field["type"] } : x)),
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
              onChange={(e) => update(inputs.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)), "Change field")}
            />
            <Checkbox
              label="list"
              checked={f.list}
              disabled={readOnly}
              onChange={(e) => update(inputs.map((x, j) => (j === i ? { ...x, list: e.target.checked } : x)), "Change field")}
            />
            {inputs[i]!.from && <span className="font-mono text-muted-foreground">← {inputs[i]!.from}</span>}
            <span className="ml-auto">
              <RemoveButton
                label={`Remove field ${f.name}`}
                disabled={readOnly}
                onClick={() => update(inputs.filter((_, j) => j !== i), "Remove field")}
              />
            </span>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <form
          className="mt-1 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (n && update([...inputs, { name: n, type: "string", required: false, list: false }], "Add field")) setName("");
          }}
        >
          <Input
            className="h-7 text-xs"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="new_field"
            aria-label={`New ${kind} field`}
          />
          <Button type="submit" size="sm" variant="ghost" disabled={!name.trim()}>
            <Plus /> Field
          </Button>
        </form>
      )}
    </div>
  );
}

function EndpointRow({ spec, before, endpoint, previewing, readOnly }: {
  spec: Spec;
  before: Spec;
  endpoint: Endpoint;
  previewing: boolean;
  readOnly: boolean;
}) {
  const [open, setOpen] = useState(false);
  const change = changeOf(before.backend.endpoints, endpoint, previewing);
  const roles = spec.requirements.roles;
  const tables = spec.database.tables;
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <li className={cn("rounded-md border bg-background/40", change && CHANGE_CLASS[change])}>
      <div className="flex items-center gap-2 p-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${endpoint.method} ${endpoint.path}`}
          onClick={() => setOpen(!open)}
          className="rounded p-1 text-muted-foreground hover:bg-muted"
        >
          <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
        </button>
        <MethodBadge method={endpoint.method} />
        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={endpoint.path}>
          {endpoint.path}
        </span>
        <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground md:block">{endpoint.summary}</span>
        {!endpoint.authRequired && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground uppercase">public</span>
        )}
        {endpoint.roles.length > 0 && (
          <span className="hidden text-[11px] text-muted-foreground sm:inline">
            {endpoint.roles.map((id) => roles.find((r) => r.id === id)?.name ?? "?").join(", ")}
          </span>
        )}
        <RemoveButton
          label={`Remove ${endpoint.method} ${endpoint.path}`}
          disabled={readOnly}
          onClick={() => run({ op: "removeEndpoint", endpoint: endpoint.id }, `Remove ${endpoint.method} ${endpoint.path}`)}
        />
      </div>
      {open && (
        <div className="space-y-3 border-t px-3 py-3">
          <div className="grid gap-2 sm:grid-cols-[6rem_minmax(0,1fr)]">
            <Select
              className="h-8 text-xs"
              value={endpoint.method}
              aria-label="Method"
              disabled={readOnly}
              onChange={(e) => run({ op: "updateEndpoint", endpoint: endpoint.id, method: e.target.value as HttpMethod }, "Change method")}
            >
              {HTTP_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
            <CommitInput
              value={endpoint.path}
              aria-label="Path"
              disabled={readOnly}
              className="font-mono text-xs"
              onCommit={(v) => run({ op: "updateEndpoint", endpoint: endpoint.id, path: v }, "Change path")}
            />
          </div>
          <CommitInput
            value={endpoint.summary}
            allowEmpty
            aria-label="Summary"
            placeholder="What it does"
            disabled={readOnly}
            onCommit={(v) => run({ op: "updateEndpoint", endpoint: endpoint.id, summary: v }, "Change summary")}
          />
          <Checkbox
            label="Requires sign-in"
            checked={endpoint.authRequired}
            disabled={readOnly}
            onChange={(e) =>
              run({ op: "updateEndpoint", endpoint: endpoint.id, authRequired: e.target.checked }, "Change endpoint auth")
            }
          />
          {roles.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] font-medium text-muted-foreground">Allowed roles (none = any signed-in user)</p>
              <div className="flex flex-wrap gap-1">
                {roles.map((r) => (
                  <Chip
                    key={r.id}
                    label={r.name}
                    on={endpoint.roles.includes(r.id)}
                    disabled={readOnly}
                    onClick={() =>
                      run({ op: "updateEndpoint", endpoint: endpoint.id, roles: toggle(endpoint.roles, r.id) }, "Change endpoint roles")
                    }
                  />
                ))}
              </div>
            </div>
          )}
          {tables.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] font-medium text-muted-foreground">Tables</p>
              <div className="flex flex-wrap gap-1">
                {tables.map((t) => (
                  <Chip
                    key={t.id}
                    label={t.name}
                    on={endpoint.tables.includes(t.id)}
                    disabled={readOnly}
                    onClick={() =>
                      run({ op: "updateEndpoint", endpoint: endpoint.id, tables: toggle(endpoint.tables, t.id) }, "Change endpoint tables")
                    }
                  />
                ))}
              </div>
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            <FieldsEditor spec={spec} endpoint={endpoint} kind="request" readOnly={readOnly} />
            <FieldsEditor spec={spec} endpoint={endpoint} kind="response" readOnly={readOnly} />
          </div>
        </div>
      )}
    </li>
  );
}

function CrudGenerator({ spec }: { spec: Spec }) {
  const tables = spec.database.tables.filter((t) => !junctionInfo(spec.database, t));
  const [table, setTable] = useState("");
  const [actions, setActions] = useState<CrudAction[]>([...CRUD_ACTIONS]);
  const chosen = table || tables[0]?.name || "";
  if (tables.length === 0)
    return <p className="px-2 py-1 text-xs text-muted-foreground">Add tables in the Database module to generate CRUD endpoints.</p>;
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-2 py-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen) run({ op: "generateCrud", table: chosen, actions }, `Generate CRUD for ${chosen}`);
      }}
    >
      <Select className="h-8 w-44 text-xs" value={chosen} onChange={(e) => setTable(e.target.value)} aria-label="Table for CRUD">
        {tables.map((t) => (
          <option key={t.id} value={t.name}>
            {t.name}
          </option>
        ))}
      </Select>
      {CRUD_ACTIONS.map((a) => (
        <Checkbox
          key={a}
          label={CRUD_LABEL[a]}
          checked={actions.includes(a)}
          onChange={(e) => setActions(e.target.checked ? [...actions, a] : actions.filter((x) => x !== a))}
        />
      ))}
      <Button type="submit" size="sm" variant="outline" disabled={actions.length === 0}>
        <Wand2 /> Generate CRUD
      </Button>
    </form>
  );
}

function AddEndpointForm() {
  const [method, setMethod] = useState<HttpMethod>("GET");
  const [path, setPath] = useState("");
  return (
    <form
      className="flex gap-2 px-2 pb-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (path.trim() && run({ op: "addEndpoint", method, path: path.trim() }, `Add ${method} ${path.trim()}`)) setPath("");
      }}
    >
      <Select className="h-8 w-24 text-xs" value={method} onChange={(e) => setMethod(e.target.value as HttpMethod)} aria-label="New endpoint method">
        {HTTP_METHODS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </Select>
      <Input
        className="font-mono text-xs"
        value={path}
        onChange={(e) => setPath(e.target.value)}
        placeholder="/api/orders/:id/cancel"
        aria-label="New endpoint path"
      />
      <Button type="submit" size="sm" variant="outline" className="h-8" disabled={!path.trim()}>
        <Plus /> Add
      </Button>
    </form>
  );
}

function PermissionMatrix({ spec, readOnly }: { spec: Spec; readOnly: boolean }) {
  const b = spec.backend;
  const roles = spec.requirements.roles;
  const resources = useMemo(
    () => [...new Set([...b.endpoints.map((e) => e.resource), ...b.permissions.map((p) => p.resource)])].sort(),
    [b.endpoints, b.permissions],
  );
  if (roles.length === 0)
    return <p className="px-2 py-1 text-xs text-muted-foreground">Add roles in Requirements to fill in the permission matrix.</p>;
  if (resources.length === 0)
    return <p className="px-2 py-1 text-xs text-muted-foreground">Add endpoints first: each resource gets a row.</p>;
  const actionsOf = (roleId: string, resource: string) =>
    b.permissions.find((p) => p.roleId === roleId && p.resource === resource)?.actions ?? [];

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="text-muted-foreground">
            <th className="px-2 py-1 text-left font-medium">Resource</th>
            {roles.map((r) => (
              <th key={r.id} className="border-l px-2 py-1 text-center font-medium" colSpan={4}>
                {r.name}
              </th>
            ))}
          </tr>
          <tr className="text-[10px] text-muted-foreground">
            <th />
            {roles.map((r) =>
              CRUD_ACTIONS.map((a, i) => (
                <th key={`${r.id}-${a}`} className={cn("px-1 pb-1 font-normal", i === 0 && "border-l")} title={CRUD_LABEL[a]}>
                  {CRUD_LABEL[a][0]}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {resources.map((res) => (
            <tr key={res} className="border-t">
              <td className="px-2 py-1 font-mono">{res}</td>
              {roles.map((r) => {
                const current = actionsOf(r.id, res);
                return CRUD_ACTIONS.map((a, i) => (
                  <td key={`${r.id}-${a}`} className={cn("px-1 py-1 text-center", i === 0 && "border-l")}>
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
                            actions: e.target.checked ? [...current, a] : current.filter((x) => x !== a),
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

function JobForm() {
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<JobTrigger>("schedule");
  const [schedule, setSchedule] = useState("0 2 * * *");
  return (
    <form
      className="mt-1 grid grid-cols-1 gap-2 px-1 pb-1 sm:grid-cols-[minmax(0,1.5fr)_10rem_minmax(0,1fr)_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && run({ op: "addJob", name: name.trim(), trigger, schedule }, `Add job ${name.trim()}`)) setName("");
      }}
    >
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Send daily digest" aria-label="New job name" />
      <Select
        value={trigger}
        aria-label="New job trigger"
        onChange={(e) => {
          const t = e.target.value as JobTrigger;
          setTrigger(t);
          setSchedule(t === "schedule" ? "0 2 * * *" : t === "event" ? "order.paid" : "");
        }}
      >
        {JOB_TRIGGERS.map((t) => (
          <option key={t} value={t}>
            {TRIGGER_LABEL[t]}
          </option>
        ))}
      </Select>
      <Input
        className="font-mono text-xs"
        value={schedule}
        disabled={trigger === "manual"}
        onChange={(e) => setSchedule(e.target.value)}
        aria-label="New job schedule or event"
      />
      <Button type="submit" size="sm" variant="outline" className="h-8" disabled={!name.trim()}>
        <Plus /> Add
      </Button>
    </form>
  );
}

export function BackendView() {
  const { spec, current, previewing, readOnly } = useModulePreview();
  const b = spec.backend;
  const groups = useMemo(() => {
    const map = new Map<string, Endpoint[]>();
    for (const e of b.endpoints) map.set(e.resource, [...(map.get(e.resource) ?? []), e]);
    return [...map.entries()].sort(([a], [z]) => a.localeCompare(z));
  }, [b.endpoints]);
  const removed = removedItems(current.backend.endpoints, b.endpoints, previewing);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        {previewing && <PreviewBanner />}

        {b.endpoints.length === 0 && !previewing && (
          <div className="rounded-lg border border-dashed bg-card px-4 py-6 text-center">
            <Server className="mx-auto size-5 text-primary" aria-hidden />
            <h2 className="mt-2 text-sm font-semibold">Design your API</h2>
            <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
              Ask the AI (&ldquo;generate CRUD endpoints for every table&rdquo;) or use the CRUD generator below. Endpoints
              link to your tables and roles, and the OpenAPI document is in the Code tab.
            </p>
          </div>
        )}

        <section className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-3">
          <label className="text-xs font-medium text-muted-foreground">
            Stack
            <Select
              className="mt-1"
              value={b.stack}
              disabled={readOnly}
              onChange={(e) => run({ op: "setStack", stack: e.target.value as (typeof STACKS)[number] }, "Change stack")}
            >
              {STACKS.map((s) => (
                <option key={s} value={s}>
                  {STACK_LABEL[s]}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Authentication
            <Select
              className="mt-1"
              value={b.auth.strategy}
              disabled={readOnly}
              onChange={(e) => {
                const strategy = e.target.value as (typeof AUTH_STRATEGIES)[number];
                run(
                  strategy === "oauth"
                    ? { op: "setAuth", strategy, providers: b.auth.providers.length ? b.auth.providers : ["google"] }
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
          </label>
          {b.auth.strategy === "oauth" && (
            <div className="text-xs font-medium text-muted-foreground">
              Providers
              <div className="mt-2 flex flex-wrap gap-1">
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
                          providers: b.auth.providers.includes(p) ? b.auth.providers.filter((x) => x !== p) : [...b.auth.providers, p],
                        },
                        "Change OAuth providers",
                      )
                    }
                  />
                ))}
              </div>
            </div>
          )}
        </section>

        <DocSection title="Endpoints" count={b.endpoints.length} description="Grouped by resource. Expand an endpoint to edit its fields, roles and tables.">
          {!readOnly && <CrudGenerator spec={spec} />}
          <div className="mt-2 space-y-3">
            {groups.map(([resource, endpoints]) => (
              <div key={resource}>
                <p className="px-2 pb-1 font-mono text-[11px] font-semibold text-muted-foreground">{resource}</p>
                <ul className="space-y-1">
                  {endpoints.map((e) => (
                    <EndpointRow key={e.id} spec={spec} before={current} endpoint={e} previewing={previewing} readOnly={readOnly} />
                  ))}
                </ul>
              </div>
            ))}
            {removed.length > 0 && (
              <ul className="space-y-1">
                {removed.map((e) => (
                  <li key={e.id} className={cn("flex items-center gap-2 rounded-md px-3 py-1.5", CHANGE_CLASS.removed)}>
                    <MethodBadge method={e.method} />
                    <span className="font-mono text-xs">{e.path}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!readOnly && <AddEndpointForm />}
        </DocSection>

        <DocSection title="Permissions" description="Which role may create, read, update or delete each resource.">
          <PermissionMatrix spec={spec} readOnly={readOnly} />
        </DocSection>

        <DocSection title="Background jobs" count={b.jobs.length} description="Scheduled tasks (cron), event handlers and manual jobs.">
          <ul className="space-y-1">
            {b.jobs.map((j) => {
              const change = changeOf(current.backend.jobs, j, previewing);
              return (
                <li
                  key={j.id}
                  className={cn(
                    "grid grid-cols-1 gap-2 rounded-md p-1 sm:grid-cols-[minmax(0,1.5fr)_10rem_minmax(0,1fr)_1.75rem] sm:items-center",
                    change && CHANGE_CLASS[change],
                  )}
                >
                  <CommitInput
                    value={j.name}
                    aria-label="Job name"
                    disabled={readOnly}
                    onCommit={(v) => run({ op: "updateJob", job: j.id, name: v }, "Rename job")}
                  />
                  <Select
                    value={j.trigger}
                    aria-label={`${j.name} trigger`}
                    disabled={readOnly}
                    onChange={(e) => {
                      const trigger = e.target.value as JobTrigger;
                      run(
                        {
                          op: "updateJob",
                          job: j.id,
                          trigger,
                          schedule: trigger === "schedule" ? "0 2 * * *" : trigger === "event" ? "event.name" : "",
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
                  <CommitInput
                    value={j.schedule}
                    allowEmpty
                    aria-label={`${j.name} schedule`}
                    disabled={readOnly || j.trigger === "manual"}
                    className="font-mono text-xs"
                    onCommit={(v) => run({ op: "updateJob", job: j.id, schedule: v }, "Change job schedule")}
                  />
                  <RemoveButton label={`Remove job ${j.name}`} disabled={readOnly} onClick={() => run({ op: "removeJob", job: j.id }, `Remove job ${j.name}`)} />
                </li>
              );
            })}
          </ul>
          {!readOnly && <JobForm />}
        </DocSection>

        <DocSection title="Environment variables" count={b.envVars.length} description="Settings the server needs at runtime. Secret values never go in the repository.">
          <ul className="space-y-1">
            {b.envVars.map((v) => {
              const change = changeOf(current.backend.envVars, v, previewing);
              return (
                <li
                  key={v.id}
                  className={cn(
                    "grid grid-cols-1 gap-2 rounded-md p-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_6rem_1.75rem] sm:items-center",
                    change && CHANGE_CLASS[change],
                  )}
                >
                  <CommitInput
                    value={v.name}
                    aria-label="Env var name"
                    disabled={readOnly}
                    className="font-mono text-xs"
                    onCommit={(n) => run({ op: "updateEnvVar", envVar: v.id, name: n.toUpperCase() }, "Rename env var")}
                  />
                  <CommitInput
                    value={v.description}
                    allowEmpty
                    aria-label={`${v.name} description`}
                    placeholder="What it is for"
                    disabled={readOnly}
                    onCommit={(d) => run({ op: "updateEnvVar", envVar: v.id, description: d }, "Describe env var")}
                  />
                  <Checkbox
                    label="Secret"
                    checked={v.secret}
                    disabled={readOnly}
                    onChange={(e) => run({ op: "updateEnvVar", envVar: v.id, secret: e.target.checked }, "Change env var")}
                  />
                  <RemoveButton
                    label={`Remove ${v.name}`}
                    disabled={readOnly}
                    onClick={() => run({ op: "removeEnvVar", envVar: v.id }, `Remove ${v.name}`)}
                  />
                </li>
              );
            })}
          </ul>
          <AddRow
            placeholder="NEW_VARIABLE"
            label="New env var name"
            disabled={readOnly}
            onAdd={(n) => run({ op: "addEnvVar", name: n.toUpperCase().replace(/[^A-Z0-9_]/g, "_") }, `Add ${n}`)}
          />
        </DocSection>
      </div>
    </div>
  );
}
