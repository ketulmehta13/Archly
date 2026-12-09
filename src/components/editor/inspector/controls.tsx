"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import { Input, Label, Select } from "@/components/ui/fields";
import { isIntegerType, isNumericType, isTemporalType } from "@/core/schema/dialects";
import type { ColumnType, ColumnTypeKind, DefaultValue, Schema } from "@/core/schema/types";

/** Text input that commits on blur / Enter and reverts on Escape or rejection. */
export function CommitInput({
  value,
  onCommit,
  allowEmpty,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onBlur"> & {
  value: string;
  /** Return false to signal the edit was rejected (input reverts). */
  onCommit: (next: string) => boolean | void;
  allowEmpty?: boolean;
}) {
  return (
    <Input
      key={value}
      defaultValue={value}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const el = e.currentTarget;
        const next = el.value.trim();
        if (next === value) return;
        if (!next && !allowEmpty) {
          el.value = value;
          return;
        }
        if (onCommit(next) === false) el.value = value;
      }}
      {...props}
    />
  );
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-b px-4 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

const KINDS: { kind: ColumnTypeKind; label: string }[] = [
  { kind: "uuid", label: "uuid" },
  { kind: "string", label: "varchar(n)" },
  { kind: "text", label: "text" },
  { kind: "smallint", label: "smallint" },
  { kind: "int", label: "int" },
  { kind: "bigint", label: "bigint" },
  { kind: "decimal", label: "decimal(p,s)" },
  { kind: "float", label: "float" },
  { kind: "double", label: "double" },
  { kind: "boolean", label: "boolean" },
  { kind: "date", label: "date" },
  { kind: "time", label: "time" },
  { kind: "timestamp", label: "timestamp" },
  { kind: "json", label: "json" },
  { kind: "binary", label: "binary" },
  { kind: "enum", label: "enum" },
];

function typeForKind(kind: ColumnTypeKind, schema: Schema): ColumnType | null {
  switch (kind) {
    case "string":
      return { kind, length: 255 };
    case "decimal":
      return { kind, precision: 10, scale: 2 };
    case "timestamp":
      return { kind, withTimezone: schema.dialect === "postgres" };
    case "enum":
      return schema.enums[0] ? { kind, enumId: schema.enums[0].id } : null;
    default:
      return { kind } as ColumnType;
  }
}

export function TypeEditor({
  id,
  value,
  schema,
  onChange,
}: {
  id: string;
  value: ColumnType;
  schema: Schema;
  onChange: (t: ColumnType) => void;
}) {
  const num = (v: string, fallback: number) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) ? n : fallback;
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        id={id}
        className="w-36"
        value={value.kind}
        onChange={(e) => {
          const t = typeForKind(e.target.value as ColumnTypeKind, schema);
          if (t) onChange(t);
        }}
      >
        {KINDS.map((k) => (
          <option key={k.kind} value={k.kind} disabled={k.kind === "enum" && schema.enums.length === 0}>
            {k.label}
          </option>
        ))}
      </Select>
      {value.kind === "string" && (
        <CommitInput
          aria-label="Length"
          inputMode="numeric"
          className="w-20"
          value={String(value.length)}
          onCommit={(v) => onChange({ kind: "string", length: num(v, value.length) })}
        />
      )}
      {value.kind === "decimal" && (
        <>
          <CommitInput
            aria-label="Precision"
            inputMode="numeric"
            className="w-14"
            value={String(value.precision)}
            onCommit={(v) => onChange({ ...value, precision: num(v, value.precision) })}
          />
          <CommitInput
            aria-label="Scale"
            inputMode="numeric"
            className="w-14"
            value={String(value.scale)}
            onCommit={(v) => onChange({ ...value, scale: num(v, value.scale) })}
          />
        </>
      )}
      {value.kind === "timestamp" && schema.dialect === "postgres" && (
        <label className="inline-flex items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            className="size-3.5 accent-[var(--primary)]"
            checked={value.withTimezone}
            onChange={(e) => onChange({ kind: "timestamp", withTimezone: e.target.checked })}
          />
          with time zone
        </label>
      )}
      {value.kind === "enum" && (
        <Select
          aria-label="Enum"
          className="w-36"
          value={value.enumId}
          onChange={(e) => onChange({ kind: "enum", enumId: e.target.value })}
        >
          {schema.enums.map((en) => (
            <option key={en.id} value={en.id}>
              {en.name}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
}

type DefaultKind = "none" | DefaultValue["kind"];

export function DefaultEditor({
  id,
  value,
  type,
  schema,
  onChange,
}: {
  id: string;
  value: DefaultValue | undefined;
  type: ColumnType;
  schema: Schema;
  onChange: (d: DefaultValue | null) => void;
}) {
  const kind: DefaultKind = value?.kind ?? "none";
  const options: { k: DefaultKind; label: string; show: boolean }[] = [
    { k: "none", label: "No default", show: true },
    { k: "literal", label: "Value", show: type.kind !== "binary" },
    { k: "now", label: "now()", show: isTemporalType(type) },
    { k: "uuid", label: "uuid()", show: type.kind === "uuid" || type.kind === "string" },
    { k: "autoincrement", label: "auto-increment", show: isIntegerType(type) },
  ];
  const literal = value?.kind === "literal" ? value.value : null;
  const enumValues =
    type.kind === "enum" ? (schema.enums.find((e) => e.id === type.enumId)?.values ?? []) : null;

  const parseLiteral = (raw: string): DefaultValue => {
    if (isNumericType(type)) {
      const n = Number(raw);
      return { kind: "literal", value: Number.isFinite(n) ? n : raw };
    }
    return { kind: "literal", value: raw };
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        id={id}
        className="w-36"
        value={kind}
        onChange={(e) => {
          const k = e.target.value as DefaultKind;
          if (k === "none") return onChange(null);
          if (k === "literal") {
            if (type.kind === "boolean") return onChange({ kind: "literal", value: false });
            if (enumValues?.[0]) return onChange({ kind: "literal", value: enumValues[0] });
            if (isNumericType(type)) return onChange({ kind: "literal", value: 0 });
            return onChange({ kind: "literal", value: "" });
          }
          onChange({ kind: k } as DefaultValue);
        }}
      >
        {options
          .filter((o) => o.show || o.k === kind)
          .map((o) => (
            <option key={o.k} value={o.k}>
              {o.label}
            </option>
          ))}
      </Select>
      {kind === "literal" &&
        (type.kind === "boolean" ? (
          <Select
            aria-label="Default value"
            className="w-24"
            value={String(literal)}
            onChange={(e) => onChange({ kind: "literal", value: e.target.value === "true" })}
          >
            <option value="true">true</option>
            <option value="false">false</option>
          </Select>
        ) : enumValues ? (
          <Select
            aria-label="Default value"
            className="w-36"
            value={String(literal ?? "")}
            onChange={(e) => onChange({ kind: "literal", value: e.target.value })}
          >
            {enumValues.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </Select>
        ) : (
          <CommitInput
            aria-label="Default value"
            className="w-36"
            allowEmpty
            value={literal === null ? "" : String(literal)}
            onCommit={(v) => onChange(parseLiteral(v))}
          />
        ))}
    </div>
  );
}
