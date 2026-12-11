"use client";

import { Database, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/fields";
import { Tooltip } from "@/components/ui/overlays";
import type { RequirementsOp } from "@/core/modules/requirements/ops";
import { requirementsToText } from "@/core/modules/requirements/prompt";
import { COMPLEXITIES, NOTE_CATEGORIES, PRIORITIES } from "@/core/modules/requirements/schema";
import type { NoteCategory, Requirements } from "@/core/modules/requirements/schema";
import { COMPLEXITY_DAYS, COMPLEXITY_LABEL, estimate } from "@/core/modules/requirements/validate";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { CommitInput } from "../inspector/controls";
import { CHANGE_CLASS, changeOf, removedItems, useModulePreview } from "./use-preview";

const PRIORITY_LABEL = { mvp: "MVP", later: "Later" } as const;
const NOTE_LABEL: Record<NoteCategory, string> = {
  performance: "Performance",
  security: "Security",
  accessibility: "Accessibility",
  reliability: "Reliability",
  compliance: "Compliance",
  other: "Other",
};

const run = (op: RequirementsOp, label: string) => runOps([op], label);

/** A card section of a module document, with an optional action in the header. */
export function DocSection({
  title,
  count,
  description,
  action,
  children,
}: {
  title: string;
  count?: number;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border bg-card">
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
function AddRow({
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

function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  if (disabled) return null;
  return (
    <Tooltip content={label}>
      <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} className="shrink-0">
        <Trash2 />
      </Button>
    </Tooltip>
  );
}

/** Builds the request that asks the database agent for a schema covering the requirements. */
export function databaseRequest(r: Requirements): string {
  const text = requirementsToText({ ...r, stories: r.stories.slice(0, 15), notes: [] });
  return `Design the database tables for these requirements (MVP features first).\n${text}`.slice(0, 1990);
}

export function RequirementsView() {
  const { spec, current, previewing, readOnly } = useModulePreview();
  const r = spec.requirements;
  const before = current.requirements;
  const setModule = useUi((s) => s.setModule);
  const send = useChat((s) => s.send);
  const sending = useChat((s) => s.sending);
  const est = estimate(r);
  const roleName = (id: string) => r.roles.find((x) => x.id === id)?.name ?? "?";
  const empty = !r.appName && !r.pitch && r.features.length === 0 && r.roles.length === 0;

  const [storyRole, setStoryRole] = useState("");
  const [storyWant, setStoryWant] = useState("");
  const [storySoThat, setStorySoThat] = useState("");
  const [storyFeature, setStoryFeature] = useState("");
  const [noteCategory, setNoteCategory] = useState<NoteCategory>("security");

  const draftDatabase = () => {
    setModule("database");
    void send(databaseRequest(r));
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
        {previewing && (
          <p className="rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-xs text-primary">
            Previewing the AI draft. Apply or discard it in the chat.
          </p>
        )}

        {empty && !previewing && (
          <div className="rounded-lg border border-dashed bg-card px-4 py-6 text-center">
            <Sparkles className="mx-auto size-5 text-primary" aria-hidden />
            <h2 className="mt-2 text-sm font-semibold">Start with your idea</h2>
            <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
              Describe the app in the AI chat (for example &ldquo;a booking app for a hair salon&rdquo;) and review the
              drafted features, roles and stories, or fill them in below.
            </p>
          </div>
        )}

        <section className="rounded-lg border bg-card p-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
            <div>
              <label htmlFor="req-app-name" className="text-xs font-medium text-muted-foreground">
                App name
              </label>
              <CommitInput
                id="req-app-name"
                value={r.appName}
                allowEmpty
                disabled={readOnly}
                placeholder="Untitled app"
                onCommit={(v) => run({ op: "setAppInfo", appName: v }, "Rename the app")}
                className="mt-1 font-semibold"
              />
            </div>
            <div>
              <label htmlFor="req-pitch" className="text-xs font-medium text-muted-foreground">
                One-line pitch
              </label>
              <CommitInput
                id="req-pitch"
                value={r.pitch}
                allowEmpty
                disabled={readOnly}
                maxLength={300}
                placeholder="What the app does, for whom"
                onCommit={(v) => run({ op: "setAppInfo", pitch: v }, "Change the pitch")}
                className="mt-1"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>
              {r.features.filter((f) => f.priority === "mvp").length} MVP features · {r.roles.length} roles ·{" "}
              {r.stories.length} stories
            </span>
            {est.mvpDays > 0 && (
              <span title={`Small ${COMPLEXITY_DAYS.small}d · Medium ${COMPLEXITY_DAYS.medium}d · Large ${COMPLEXITY_DAYS.large}d per feature`}>
                MVP estimate: about {est.mvpWeeks} week{est.mvpWeeks === 1 ? "" : "s"} for one developer ({est.mvpDays}{" "}
                days; everything {est.totalDays} days)
              </span>
            )}
            {r.features.length > 0 && !readOnly && (
              <Button size="sm" variant="outline" className="ml-auto" disabled={sending} onClick={draftDatabase}>
                <Database /> Draft the database from these requirements
              </Button>
            )}
          </div>
        </section>

        <DocSection
          title="Features"
          count={r.features.length}
          description="What the app does. MVP features are what the first release cannot ship without."
        >
          {r.features.length > 0 && (
            <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_6rem_7rem_1.75rem] gap-2 px-2 pb-1 text-[11px] font-medium text-muted-foreground sm:grid">
              <span>Name</span>
              <span>Description</span>
              <span>Priority</span>
              <span>Complexity</span>
              <span />
            </div>
          )}
          <ul className="space-y-1">
            {r.features.map((f) => {
              const change = changeOf(before.features, f, previewing);
              return (
              <li
                key={f.id}
                className={cn(
                  "grid grid-cols-1 gap-2 rounded-md p-1 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_6rem_7rem_1.75rem] sm:items-center",
                  change && CHANGE_CLASS[change],
                )}
              >
                <CommitInput
                  value={f.name}
                  aria-label="Feature name"
                  disabled={readOnly}
                  onCommit={(v) => run({ op: "updateFeature", feature: f.id, name: v }, "Rename feature")}
                />
                <CommitInput
                  value={f.description}
                  allowEmpty
                  aria-label={`${f.name} description`}
                  placeholder="Description"
                  disabled={readOnly}
                  onCommit={(v) => run({ op: "updateFeature", feature: f.id, description: v }, "Describe feature")}
                />
                <Select
                  value={f.priority}
                  aria-label={`${f.name} priority`}
                  disabled={readOnly}
                  onChange={(e) =>
                    run(
                      { op: "updateFeature", feature: f.id, priority: e.target.value as (typeof PRIORITIES)[number] },
                      "Change priority",
                    )
                  }
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABEL[p]}
                    </option>
                  ))}
                </Select>
                <Select
                  value={f.complexity}
                  aria-label={`${f.name} complexity`}
                  disabled={readOnly}
                  onChange={(e) =>
                    run(
                      { op: "updateFeature", feature: f.id, complexity: e.target.value as (typeof COMPLEXITIES)[number] },
                      "Change complexity",
                    )
                  }
                >
                  {COMPLEXITIES.map((c) => (
                    <option key={c} value={c}>
                      {COMPLEXITY_LABEL[c]}
                    </option>
                  ))}
                </Select>
                <RemoveButton
                  label={`Remove feature ${f.name}`}
                  disabled={readOnly}
                  onClick={() => run({ op: "removeFeature", feature: f.id }, `Remove feature ${f.name}`)}
                />
              </li>
              );
            })}
            {removedItems(before.features, r.features, previewing).map((f) => (
              <li key={f.id} className={cn("rounded-md px-3 py-1.5 text-sm", CHANGE_CLASS.removed)}>
                {f.name}
              </li>
            ))}
          </ul>
          <AddRow
            placeholder="New feature, e.g. Order History"
            label="New feature name"
            disabled={readOnly}
            onAdd={(name) => run({ op: "addFeature", name }, `Add feature ${name}`)}
          />
        </DocSection>

        <DocSection title="Roles" count={r.roles.length} description="Who uses the app. Roles drive permissions and pages.">
          <ul className="space-y-1">
            {r.roles.map((role) => {
              const change = changeOf(before.roles, role, previewing);
              return (
                <li
                  key={role.id}
                  className={cn(
                    "grid grid-cols-1 gap-2 rounded-md p-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_1.75rem] sm:items-center",
                    change && CHANGE_CLASS[change],
                  )}
                >
                  <CommitInput
                    value={role.name}
                    aria-label="Role name"
                    disabled={readOnly}
                    onCommit={(v) => run({ op: "updateRole", role: role.id, name: v }, "Rename role")}
                  />
                  <CommitInput
                    value={role.description}
                    allowEmpty
                    aria-label={`${role.name} description`}
                    placeholder="What they do"
                    disabled={readOnly}
                    onCommit={(v) => run({ op: "updateRole", role: role.id, description: v }, "Describe role")}
                  />
                  <RemoveButton
                    label={`Remove role ${role.name}`}
                    disabled={readOnly}
                    onClick={() => run({ op: "removeRole", role: role.id }, `Remove role ${role.name}`)}
                  />
                </li>
              );
            })}
            {removedItems(before.roles, r.roles, previewing).map((x) => (
              <li key={x.id} className={cn("rounded-md px-3 py-1.5 text-sm", CHANGE_CLASS.removed)}>
                {x.name}
              </li>
            ))}
          </ul>
          <AddRow
            placeholder="New role, e.g. Customer"
            label="New role name"
            disabled={readOnly}
            onAdd={(name) => run({ op: "addRole", name }, `Add role ${name}`)}
          />
        </DocSection>

        <DocSection title="User stories" count={r.stories.length} description="As a <role>, I want to <action> so that <benefit>.">
          <ul className="space-y-1">
            {r.stories.map((s) => {
              const change = changeOf(before.stories, s, previewing);
              return (
                <li
                  key={s.id}
                  className={cn(
                    "grid grid-cols-1 gap-2 rounded-md p-1 text-sm sm:grid-cols-[8rem_minmax(0,2fr)_minmax(0,1.5fr)_9rem_1.75rem] sm:items-center",
                    change && CHANGE_CLASS[change],
                  )}
                >
                  <Select
                    value={s.roleId}
                    aria-label="Story role"
                    disabled={readOnly}
                    onChange={(e) => run({ op: "updateStory", story: s.id, role: e.target.value }, "Change story role")}
                  >
                    {r.roles.map((x) => (
                      <option key={x.id} value={x.id}>
                        As {x.name}
                      </option>
                    ))}
                  </Select>
                  <CommitInput
                    value={s.want}
                    aria-label={`Story of ${roleName(s.roleId)}: I want to`}
                    disabled={readOnly}
                    onCommit={(v) => run({ op: "updateStory", story: s.id, want: v }, "Edit story")}
                  />
                  <CommitInput
                    value={s.soThat}
                    allowEmpty
                    aria-label="So that"
                    placeholder="so that…"
                    disabled={readOnly}
                    onCommit={(v) => run({ op: "updateStory", story: s.id, soThat: v }, "Edit story")}
                  />
                  <Select
                    value={s.featureId ?? ""}
                    aria-label="Story feature"
                    disabled={readOnly}
                    onChange={(e) =>
                      run({ op: "updateStory", story: s.id, feature: e.target.value || null }, "Link story to feature")
                    }
                  >
                    <option value="">No feature</option>
                    {r.features.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </Select>
                  <RemoveButton
                    label="Remove story"
                    disabled={readOnly}
                    onClick={() => run({ op: "removeStory", story: s.id }, "Remove story")}
                  />
                </li>
              );
            })}
            {removedItems(before.stories, r.stories, previewing).map((s) => (
              <li key={s.id} className={cn("rounded-md px-3 py-1.5 text-sm", CHANGE_CLASS.removed)}>
                I want to {s.want}
              </li>
            ))}
          </ul>
          {!readOnly &&
            (r.roles.length === 0 ? (
              <p className="px-2 py-1 text-xs text-muted-foreground">Add a role first to write stories.</p>
            ) : (
              <form
                className="mt-1 grid grid-cols-1 gap-2 px-1 pb-1 sm:grid-cols-[8rem_minmax(0,2fr)_minmax(0,1.5fr)_9rem_auto]"
                onSubmit={(e) => {
                  e.preventDefault();
                  const role = storyRole || r.roles[0]!.id;
                  if (!storyWant.trim()) return;
                  const ok = run(
                    {
                      op: "addStory",
                      role,
                      want: storyWant.trim(),
                      soThat: storySoThat.trim(),
                      feature: storyFeature || null,
                    },
                    "Add story",
                  );
                  if (ok) {
                    setStoryWant("");
                    setStorySoThat("");
                  }
                }}
              >
                <Select value={storyRole || r.roles[0]!.id} onChange={(e) => setStoryRole(e.target.value)} aria-label="New story role">
                  {r.roles.map((x) => (
                    <option key={x.id} value={x.id}>
                      As {x.name}
                    </option>
                  ))}
                </Select>
                <Input
                  value={storyWant}
                  onChange={(e) => setStoryWant(e.target.value)}
                  placeholder="I want to…"
                  aria-label="New story: I want to"
                />
                <Input
                  value={storySoThat}
                  onChange={(e) => setStorySoThat(e.target.value)}
                  placeholder="so that…"
                  aria-label="New story: so that"
                />
                <Select value={storyFeature} onChange={(e) => setStoryFeature(e.target.value)} aria-label="New story feature">
                  <option value="">No feature</option>
                  {r.features.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </Select>
                <Button type="submit" size="sm" variant="outline" className="h-8" disabled={!storyWant.trim()}>
                  <Plus /> Add
                </Button>
              </form>
            ))}
        </DocSection>

        <DocSection
          title="Non-functional notes"
          count={r.notes.length}
          description="Performance, security, accessibility and other constraints."
        >
          <ul className="space-y-1">
            {r.notes.map((n) => {
              const change = changeOf(before.notes, n, previewing);
              return (
                <li key={n.id} className={cn("flex items-start gap-2 rounded-md px-2 py-1.5 text-sm", change && CHANGE_CLASS[change])}>
                  <span className="mt-0.5 shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground uppercase">
                    {NOTE_LABEL[n.category]}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap">{n.text}</span>
                  <RemoveButton
                    label="Remove note"
                    disabled={readOnly}
                    onClick={() => run({ op: "removeNote", note: n.id }, "Remove note")}
                  />
                </li>
              );
            })}
          </ul>
          {!readOnly && <NoteForm category={noteCategory} setCategory={setNoteCategory} />}
        </DocSection>
      </div>
    </div>
  );
}

function NoteForm({ category, setCategory }: { category: NoteCategory; setCategory: (c: NoteCategory) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="mt-1 grid grid-cols-1 gap-2 px-1 pb-1 sm:grid-cols-[9rem_minmax(0,1fr)_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() && run({ op: "addNote", category, text: text.trim() }, "Add note")) setText("");
      }}
    >
      <Select value={category} onChange={(e) => setCategory(e.target.value as NoteCategory)} aria-label="Note category">
        {NOTE_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {NOTE_LABEL[c]}
          </option>
        ))}
      </Select>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={1}
        className="min-h-8"
        placeholder="e.g. Pages load in under 2 seconds on 4G"
        aria-label="Note text"
      />
      <Button type="submit" size="sm" variant="outline" className="h-8" disabled={!text.trim()}>
        <Plus /> Add
      </Button>
    </form>
  );
}
