"use client";

import { Database, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/fields";
import type { RequirementsOp } from "@/core/modules/requirements/ops";
import { requirementsToText } from "@/core/modules/requirements/prompt";
import {
  COMPLEXITIES,
  NOTE_CATEGORIES,
  PRIORITIES,
} from "@/core/modules/requirements/schema";
import type {
  NoteCategory,
  Requirements,
} from "@/core/modules/requirements/schema";
import {
  COMPLEXITY_DAYS,
  COMPLEXITY_LABEL,
  estimate,
} from "@/core/modules/requirements/validate";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { CommitInput } from "../inspector/controls";
import {
  closeOnEscape,
  copyName,
  DocPage,
  DocSection,
  ExpandRow,
  Field,
  FormButtons,
  GroupHeader,
  InlineAdd,
  ModuleEmpty,
  RemoveButton,
  Tag,
} from "./doc-parts";
import {
  CHANGE_CLASS,
  changeOf,
  removedItems,
  useModulePreview,
} from "./use-preview";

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

/** Builds the request that asks the database agent for a schema covering the requirements. */
export function databaseRequest(r: Requirements): string {
  const text = requirementsToText({
    ...r,
    stories: r.stories.slice(0, 15),
    notes: [],
  });
  return `Design the database tables for these requirements (MVP features first).\n${text}`.slice(
    0,
    1990,
  );
}

function RemovedRows({ names }: { names: string[] }) {
  return names.map((name, i) => (
    <li
      key={`${name}-${i}`}
      className={cn("px-3 py-2.5 pl-10 text-sm", CHANGE_CLASS.removed)}
    >
      {name}
    </li>
  ));
}

export function RequirementsView() {
  const { spec, current, previewing, readOnly } = useModulePreview();
  const r = spec.requirements;
  const before = current.requirements;
  const sending = useChat((s) => s.sending);
  const [manual, setManual] = useState(false);
  const est = estimate(r);
  const roleName = (id: string) =>
    r.roles.find((x) => x.id === id)?.name ?? "?";
  const empty =
    !r.appName &&
    !r.pitch &&
    r.features.length === 0 &&
    r.roles.length === 0 &&
    r.stories.length === 0;
  const mvp = r.features.filter((f) => f.priority === "mvp").length;

  const draftDatabase = () => {
    useUi.getState().setModule("database");
    void useChat.getState().send(databaseRequest(r));
  };

  if (empty && !previewing && !manual)
    return (
      <ModuleEmpty
        icon={<Sparkles />}
        text="Describe your app idea and the AI drafts its features, roles and user stories."
        primary={
          readOnly ? null : (
            <Button onClick={() => useUi.getState().openChat()}>
              <Sparkles /> Describe your app
            </Button>
          )
        }
        onManual={readOnly ? undefined : () => setManual(true)}
      />
    );

  const summary = [
    `${mvp} MVP feature${mvp === 1 ? "" : "s"}`,
    `${r.roles.length} role${r.roles.length === 1 ? "" : "s"}`,
    `${r.stories.length} stor${r.stories.length === 1 ? "y" : "ies"}`,
  ].join(" · ");

  return (
    <DocPage
      title="Requirements"
      summary={
        <>
          {summary}
          {est.mvpDays > 0 && (
            <span
              title={`Small ${COMPLEXITY_DAYS.small}d · Medium ${COMPLEXITY_DAYS.medium}d · Large ${COMPLEXITY_DAYS.large}d per feature, one developer. Everything: ${est.totalDays} days.`}
            >
              {" "}
              · MVP in about {est.mvpWeeks} week{est.mvpWeeks === 1 ? "" : "s"}
            </span>
          )}
        </>
      }
      primary={
        r.features.length > 0 &&
        !readOnly && (
          <Button disabled={sending} onClick={draftDatabase}>
            <Database /> Draft the database
          </Button>
        )
      }
    >
      <section className="surface grid gap-4 p-4 sm:grid-cols-[1fr_2fr]">
        <Field label="App name">
          <CommitInput
            value={r.appName}
            allowEmpty
            disabled={readOnly}
            placeholder="App name"
            onCommit={(v) =>
              run({ op: "setAppInfo", appName: v }, "Rename the app")
            }
            className="font-medium"
          />
        </Field>
        <Field label="One-line pitch">
          <CommitInput
            value={r.pitch}
            allowEmpty
            disabled={readOnly}
            maxLength={300}
            placeholder="What it does, for whom"
            onCommit={(v) =>
              run({ op: "setAppInfo", pitch: v }, "Change the pitch")
            }
          />
        </Field>
      </section>

      <DocSection
        title="Features"
        count={r.features.length}
        isEmpty={r.features.length === 0 && !previewing}
        emptyHint="No features yet."
        add={
          readOnly
            ? undefined
            : {
                label: "Add feature",
                render: (close) => (
                  <InlineAdd
                    placeholder="Feature name"
                    label="New feature name"
                    onClose={close}
                    onAdd={(name) =>
                      run({ op: "addFeature", name }, `Add feature ${name}`)
                    }
                  />
                ),
              }
        }
      >
        <ul className="divide-y">
          {PRIORITIES.flatMap((p) => {
            const group = r.features.filter((f) => f.priority === p);
            if (group.length === 0) return [];
            return [
              <GroupHeader
                key={`group-${p}`}
                label={PRIORITY_LABEL[p]}
                count={group.length}
              />,
              ...group.map((f) => (
                <ExpandRow
                  key={f.id}
                  label={`Feature ${f.name}`}
                  change={changeOf(before.features, f, previewing)}
                  onRemove={
                    readOnly
                      ? undefined
                      : () =>
                          run(
                            { op: "removeFeature", feature: f.id },
                            `Remove feature ${f.name}`,
                          )
                  }
                  onDuplicate={
                    readOnly
                      ? undefined
                      : () =>
                          run(
                            {
                              op: "addFeature",
                              name: copyName(
                                f.name,
                                r.features.map((x) => x.name),
                              ),
                              description: f.description,
                              priority: f.priority,
                              complexity: f.complexity,
                            },
                            `Duplicate feature ${f.name}`,
                          )
                  }
                  summary={
                    <>
                      <span className="shrink-0 font-medium">{f.name}</span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {f.description}
                      </span>
                      <Tag
                        className={
                          f.priority === "mvp"
                            ? "bg-primary/10 text-primary"
                            : undefined
                        }
                      >
                        {PRIORITY_LABEL[f.priority]}
                      </Tag>
                      <span className="hidden w-16 shrink-0 text-xs text-muted-foreground sm:inline">
                        {COMPLEXITY_LABEL[f.complexity]}
                      </span>
                    </>
                  }
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Name">
                      <CommitInput
                        value={f.name}
                        disabled={readOnly}
                        onCommit={(v) =>
                          run(
                            { op: "updateFeature", feature: f.id, name: v },
                            "Rename feature",
                          )
                        }
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Priority">
                        <Select
                          value={f.priority}
                          disabled={readOnly}
                          onChange={(e) =>
                            run(
                              {
                                op: "updateFeature",
                                feature: f.id,
                                priority: e.target
                                  .value as (typeof PRIORITIES)[number],
                              },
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
                      </Field>
                      <Field label="Complexity">
                        <Select
                          value={f.complexity}
                          disabled={readOnly}
                          onChange={(e) =>
                            run(
                              {
                                op: "updateFeature",
                                feature: f.id,
                                complexity: e.target
                                  .value as (typeof COMPLEXITIES)[number],
                              },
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
                      </Field>
                    </div>
                  </div>
                  <Field label="Description">
                    <CommitInput
                      value={f.description}
                      allowEmpty
                      placeholder="What it lets users do"
                      disabled={readOnly}
                      onCommit={(v) =>
                        run(
                          {
                            op: "updateFeature",
                            feature: f.id,
                            description: v,
                          },
                          "Describe feature",
                        )
                      }
                    />
                  </Field>
                </ExpandRow>
              )),
            ];
          })}
          <RemovedRows
            names={removedItems(before.features, r.features, previewing).map(
              (f) => f.name,
            )}
          />
        </ul>
      </DocSection>

      <DocSection
        title="Roles"
        count={r.roles.length}
        isEmpty={r.roles.length === 0 && !previewing}
        emptyHint="No roles yet. Roles drive permissions and pages."
        add={
          readOnly
            ? undefined
            : {
                label: "Add role",
                render: (close) => (
                  <InlineAdd
                    placeholder="Role name"
                    label="New role name"
                    onClose={close}
                    onAdd={(name) =>
                      run({ op: "addRole", name }, `Add role ${name}`)
                    }
                  />
                ),
              }
        }
      >
        <ul className="divide-y">
          {r.roles.map((role) => (
            <ExpandRow
              key={role.id}
              label={`Role ${role.name}`}
              change={changeOf(before.roles, role, previewing)}
              onRemove={
                readOnly
                  ? undefined
                  : () =>
                      run(
                        { op: "removeRole", role: role.id },
                        `Remove role ${role.name}`,
                      )
              }
              onDuplicate={
                readOnly
                  ? undefined
                  : () =>
                      run(
                        {
                          op: "addRole",
                          name: copyName(
                            role.name,
                            r.roles.map((x) => x.name),
                          ),
                          description: role.description,
                        },
                        `Duplicate role ${role.name}`,
                      )
              }
              summary={
                <>
                  <span className="shrink-0 font-medium">{role.name}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {role.description}
                  </span>
                </>
              }
            >
              <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
                <Field label="Name">
                  <CommitInput
                    value={role.name}
                    disabled={readOnly}
                    onCommit={(v) =>
                      run(
                        { op: "updateRole", role: role.id, name: v },
                        "Rename role",
                      )
                    }
                  />
                </Field>
                <Field label="Description">
                  <CommitInput
                    value={role.description}
                    allowEmpty
                    placeholder="What they do"
                    disabled={readOnly}
                    onCommit={(v) =>
                      run(
                        { op: "updateRole", role: role.id, description: v },
                        "Describe role",
                      )
                    }
                  />
                </Field>
              </div>
            </ExpandRow>
          ))}
          <RemovedRows
            names={removedItems(before.roles, r.roles, previewing).map(
              (x) => x.name,
            )}
          />
        </ul>
      </DocSection>

      <DocSection
        title="User stories"
        count={r.stories.length}
        isEmpty={r.stories.length === 0 && !previewing}
        emptyHint={
          r.roles.length === 0
            ? "Add a role first, then write stories for it."
            : "No stories yet."
        }
        add={
          readOnly || r.roles.length === 0
            ? undefined
            : {
                label: "Add story",
                render: (close) => <StoryForm r={r} onClose={close} />,
              }
        }
      >
        <ul className="divide-y">
          {r.stories.map((s) => {
            const feature = r.features.find((f) => f.id === s.featureId);
            return (
              <ExpandRow
                key={s.id}
                label={`Story: as ${roleName(s.roleId)}, I want to ${s.want}`}
                change={changeOf(before.stories, s, previewing)}
                onRemove={
                  readOnly
                    ? undefined
                    : () =>
                        run({ op: "removeStory", story: s.id }, "Remove story")
                }
                summary={
                  <>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="text-muted-foreground">
                        As {roleName(s.roleId)}, I want to{" "}
                      </span>
                      {s.want}
                    </span>
                    {feature && <Tag>{feature.name}</Tag>}
                  </>
                }
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Role">
                    <Select
                      value={s.roleId}
                      disabled={readOnly}
                      onChange={(e) =>
                        run(
                          {
                            op: "updateStory",
                            story: s.id,
                            role: e.target.value,
                          },
                          "Change story role",
                        )
                      }
                    >
                      {r.roles.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Feature">
                    <Select
                      value={s.featureId ?? ""}
                      disabled={readOnly}
                      onChange={(e) =>
                        run(
                          {
                            op: "updateStory",
                            story: s.id,
                            feature: e.target.value || null,
                          },
                          "Link story to feature",
                        )
                      }
                    >
                      <option value="">None</option>
                      {r.features.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="I want to">
                  <CommitInput
                    value={s.want}
                    disabled={readOnly}
                    onCommit={(v) =>
                      run(
                        { op: "updateStory", story: s.id, want: v },
                        "Edit story",
                      )
                    }
                  />
                </Field>
                <Field label="So that">
                  <CommitInput
                    value={s.soThat}
                    allowEmpty
                    placeholder="The benefit"
                    disabled={readOnly}
                    onCommit={(v) =>
                      run(
                        { op: "updateStory", story: s.id, soThat: v },
                        "Edit story",
                      )
                    }
                  />
                </Field>
              </ExpandRow>
            );
          })}
          <RemovedRows
            names={removedItems(before.stories, r.stories, previewing).map(
              (s) => `I want to ${s.want}`,
            )}
          />
        </ul>
      </DocSection>

      <DocSection
        title="Non-functional notes"
        count={r.notes.length}
        isEmpty={r.notes.length === 0 && !previewing}
        emptyHint="Performance, security, accessibility and other constraints."
        add={
          readOnly
            ? undefined
            : {
                label: "Add note",
                render: (close) => <NoteForm onClose={close} />,
              }
        }
      >
        <ul className="divide-y">
          {r.notes.map((n) => {
            const change = changeOf(before.notes, n, previewing);
            return (
              <li
                key={n.id}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 pl-4 text-sm",
                  change && CHANGE_CLASS[change],
                )}
              >
                <Tag className="w-24 text-center">{NOTE_LABEL[n.category]}</Tag>
                <span className="min-w-0 flex-1 whitespace-pre-wrap">
                  {n.text}
                </span>
                <RemoveButton
                  label="Remove note"
                  disabled={readOnly}
                  onClick={() =>
                    run({ op: "removeNote", note: n.id }, "Remove note")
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

function StoryForm({ r, onClose }: { r: Requirements; onClose: () => void }) {
  const [role, setRole] = useState(r.roles[0]?.id ?? "");
  const [want, setWant] = useState("");
  const [soThat, setSoThat] = useState("");
  const [feature, setFeature] = useState("");
  return (
    <form
      className="grid gap-3"
      onKeyDown={closeOnEscape(onClose)}
      onSubmit={(e) => {
        e.preventDefault();
        if (!want.trim()) return;
        const ok = run(
          {
            op: "addStory",
            role: role || r.roles[0]!.id,
            want: want.trim(),
            soThat: soThat.trim(),
            feature: feature || null,
          },
          "Add story",
        );
        if (ok) {
          setWant("");
          setSoThat("");
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <Field label="As">
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            {r.roles.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="I want to">
          <Input
            autoFocus
            value={want}
            onChange={(e) => setWant(e.target.value)}
            placeholder="The action"
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <Field label="So that">
          <Input
            value={soThat}
            onChange={(e) => setSoThat(e.target.value)}
            placeholder="The benefit (optional)"
          />
        </Field>
        <Field label="Feature">
          <Select value={feature} onChange={(e) => setFeature(e.target.value)}>
            <option value="">None</option>
            {r.features.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex justify-end">
        <FormButtons onClose={onClose} disabled={!want.trim()} />
      </div>
    </form>
  );
}

function NoteForm({ onClose }: { onClose: () => void }) {
  const [category, setCategory] = useState<NoteCategory>("security");
  const [text, setText] = useState("");
  return (
    <form
      className="grid gap-3"
      onKeyDown={closeOnEscape(onClose)}
      onSubmit={(e) => {
        e.preventDefault();
        if (
          text.trim() &&
          run({ op: "addNote", category, text: text.trim() }, "Add note")
        )
          setText("");
      }}
    >
      <Field label="Category">
        <Select
          value={category}
          onChange={(e) => setCategory(e.target.value as NoteCategory)}
        >
          {NOTE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {NOTE_LABEL[c]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Constraint">
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e.g. Pages load in under 2 seconds"
        />
      </Field>
      <FormButtons onClose={onClose} disabled={!text.trim()} />
    </form>
  );
}
