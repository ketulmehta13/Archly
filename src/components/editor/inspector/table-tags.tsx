"use client";

import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { suggestTableTags } from "@/core/modules/database/tags";
import { joinSpec } from "@/core/spec/types";
import type { Table } from "@/core/schema/types";
import { runOps } from "@/lib/run-ops";
import { useWorkspace } from "@/stores/workspace";
import { Chip } from "../modules/doc-parts";
import { Section } from "./controls";

/** Links a table to the requirement features and roles it serves (tableTags). */
export function TableTags({ table }: { table: Table }) {
  const requirements = useWorkspace((s) => s.extras.requirements);
  const tags = useWorkspace((s) => s.extras.tableTags[table.id]);
  const readOnly = useWorkspace((s) => s.role === "viewer");
  const { features, roles } = requirements;
  // Without requirements the inspector looks exactly as it always has.
  if (features.length === 0 && roles.length === 0) return null;

  const featureIds = tags?.features ?? [];
  const roleIds = tags?.roles ?? [];
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const suggest = () => {
    const s = useWorkspace.getState();
    const ops = suggestTableTags(joinSpec(s.schema, s.extras)).filter((o) => o.table === table.name);
    if (ops.length) runOps(ops, `Link ${table.name} to requirements`);
  };
  const untagged = featureIds.length === 0 && roleIds.length === 0;

  return (
    <Section
      title="Requirements"
      action={
        untagged &&
        !readOnly && (
          <Button size="sm" variant="ghost" onClick={suggest}>
            <Wand2 /> Suggest
          </Button>
        )
      }
    >
      {features.length > 0 && (
        <>
          <p className="mb-1 text-[11px] text-muted-foreground">Features</p>
          <div className="flex flex-wrap gap-1">
            {features.map((f) => (
              <Chip
                key={f.id}
                label={f.name}
                on={featureIds.includes(f.id)}
                disabled={readOnly}
                onClick={() =>
                  runOps(
                    [{ op: "tagTable", table: table.name, features: toggle(featureIds, f.id) }],
                    `Link ${table.name} to features`,
                  )
                }
              />
            ))}
          </div>
        </>
      )}
      {roles.length > 0 && (
        <>
          <p className="mt-2 mb-1 text-[11px] text-muted-foreground">Roles</p>
          <div className="flex flex-wrap gap-1">
            {roles.map((r) => (
              <Chip
                key={r.id}
                label={r.name}
                on={roleIds.includes(r.id)}
                disabled={readOnly}
                onClick={() =>
                  runOps([{ op: "tagTable", table: table.name, roles: toggle(roleIds, r.id) }], `Link ${table.name} to roles`)
                }
              />
            ))}
          </div>
        </>
      )}
    </Section>
  );
}
