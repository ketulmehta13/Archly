"use client";

import { Check, Code2, Download, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/fields";
import { grade, ratioLabel } from "@/core/modules/design/color";
import { contrastChecks } from "@/core/modules/design/contrast";
import type { DesignOp } from "@/core/modules/design/ops";
import { DESIGN_PRESETS, findPreset } from "@/core/modules/design/presets";
import { previewHtml } from "@/core/modules/design/preview";
import { COLOR_TOKENS, COMPONENT_STYLES, DENSITIES, FONTS, SHADOWS } from "@/core/modules/design/schema";
import type { ColorMode, ColorToken, Design } from "@/core/modules/design/schema";
import { api } from "@/lib/project-api";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { CommitInput } from "../inspector/controls";
import { Field } from "./doc-parts";
import { useModulePreview } from "./use-preview";

const run = (op: DesignOp, label: string) => runOps([op], label);

const TOKEN_LABEL: Record<ColorToken, string> = {
  primary: "Primary",
  secondary: "Secondary",
  accent: "Accent",
  background: "Background",
  surface: "Surface (cards)",
  text: "Text",
  muted: "Secondary text",
  success: "Success",
  warning: "Warning",
  danger: "Danger",
};

const SCALES: [number, string][] = [
  [1.125, "Major second (1.125)"],
  [1.2, "Minor third (1.2)"],
  [1.25, "Major third (1.25)"],
  [1.333, "Perfect fourth (1.333)"],
  [1.5, "Perfect fifth (1.5)"],
  [1.618, "Golden ratio (1.618)"],
];

const DENSITY_LABEL = { compact: "Compact", comfortable: "Comfortable", spacious: "Spacious" } as const;
const SHADOW_LABEL = { none: "None", subtle: "Subtle", medium: "Medium", strong: "Strong" } as const;
const STYLE_LABEL = { flat: "Flat", soft: "Soft", outlined: "Outlined" } as const;

/**
 * Calls `onCommit` on the input's native "change" event: for colour pickers and
 * sliders that fires once, when the user lets go, so dragging doesn't create a
 * history entry per pixel.
 */
function useCommitOnRelease(onCommit: (value: string) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef(onCommit);
  useEffect(() => {
    latest.current = onCommit;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handler = () => latest.current(el.value);
    el.addEventListener("change", handler);
    return () => el.removeEventListener("change", handler);
  }, []);
  return ref;
}

function SectionTitle({ children, action }: { children: string; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex min-h-8 items-center gap-2 px-0.5">
      <h2 className="text-[13px] font-semibold">{children}</h2>
      <div className="ml-auto">{action}</div>
    </div>
  );
}

function ModeSwitch({ mode, onChange }: { mode: ColorMode; onChange: (m: ColorMode) => void }) {
  return (
    <div role="radiogroup" aria-label="Colour mode" className="flex h-8 rounded-md bg-muted p-0.5 text-sm font-medium">
      {(["light", "dark"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          onClick={() => onChange(m)}
          className={cn(
            "rounded px-3 capitalize transition-colors",
            mode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

function ColorRow({ token, value, mode, readOnly }: { token: ColorToken; value: string; mode: ColorMode; readOnly: boolean }) {
  const commit = (v: string) => {
    const hex = v.toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(hex) && hex !== value) run({ op: "setColor", token, value: hex, mode }, `Set ${token} (${mode})`);
  };
  const ref = useCommitOnRelease(commit);
  return (
    <li className="flex items-center gap-3 py-1.5">
      <input
        ref={ref}
        type="color"
        defaultValue={value}
        disabled={readOnly}
        aria-label={`${TOKEN_LABEL[token]} colour (${mode})`}
        className="size-8 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5 disabled:cursor-default"
      />
      <span className="min-w-0 flex-1 text-sm">{TOKEN_LABEL[token]}</span>
      <CommitInput
        value={value}
        disabled={readOnly}
        aria-label={`${TOKEN_LABEL[token]} hex (${mode})`}
        maxLength={7}
        className="w-24 font-mono text-[13px]"
        onCommit={(v) => {
          const hex = (v.startsWith("#") ? v : `#${v}`).toLowerCase();
          if (!/^#[0-9a-f]{6}$/.test(hex)) return false;
          commit(hex);
        }}
      />
    </li>
  );
}

function RadiusSlider({ radius, readOnly }: { radius: number; readOnly: boolean }) {
  const [live, setLive] = useState(radius);
  const ref = useCommitOnRelease((v) => {
    const n = Number(v);
    if (n !== radius) run({ op: "setShape", radius: n }, "Change corner radius");
  });
  return (
    <Field label={`Corner radius · ${live}px`}>
      <input
        ref={ref}
        type="range"
        min={0}
        max={32}
        defaultValue={radius}
        disabled={readOnly}
        onInput={(e) => setLive(Number(e.currentTarget.value))}
        className="h-8 w-full accent-[var(--primary)]"
      />
    </Field>
  );
}

function PresetCard({ id, active, readOnly }: { id: string; active: boolean; readOnly: boolean }) {
  const p = findPreset(id)!;
  const c = p.design.colors.light;
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={readOnly}
      onClick={() => run({ op: "applyPreset", preset: p.id }, `Apply ${p.name}`)}
      title={p.description}
      className={cn(
        "group relative rounded-lg bg-card p-2 text-left shadow-surface ring-1 ring-border transition-shadow duration-150 hover:ring-primary/50 disabled:cursor-default",
        active && "ring-2 ring-primary",
      )}
    >
      <div className="flex h-9 overflow-hidden rounded-md" style={{ background: c.background }} aria-hidden>
        {[c.primary, c.secondary, c.accent].map((x) => (
          <span key={x} className="flex-1" style={{ background: x }} />
        ))}
        <span className="flex-1" style={{ background: c.surface }} />
      </div>
      <p className="mt-2 flex items-center gap-1 text-sm font-medium">
        {p.name}
        {active && <Check className="size-3.5 text-primary" aria-hidden />}
      </p>
      <p className="truncate text-xs text-muted-foreground">{p.design.typography.heading}</p>
    </button>
  );
}

function ContrastTable({ design, mode, readOnly }: { design: Design; mode: ColorMode; readOnly: boolean }) {
  const checks = contrastChecks(design.colors[mode]);
  const failing = checks.filter((c) => c.ratio < c.min).length;
  return (
    <section>
      <SectionTitle
        action={
          failing > 0 && !readOnly ? (
            <Button size="sm" variant="outline" className="h-8" onClick={() => run({ op: "fixContrast", mode }, `Fix contrast (${mode})`)}>
              <Wand2 /> Fix {failing}
            </Button>
          ) : undefined
        }
      >
        {`Contrast (${mode})`}
      </SectionTitle>
      <ul className="surface divide-y overflow-hidden">
        {checks.map((c) => {
          const pass = c.ratio >= c.min;
          const g = grade(c.ratio);
          return (
            <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span
                className="flex size-7 shrink-0 items-center justify-center rounded text-xs font-bold"
                style={{ background: c.bg, color: c.fg }}
                aria-hidden
              >
                Aa
              </span>
              <span className="min-w-0 flex-1 truncate">{c.label}</span>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">{ratioLabel(c.ratio)}:1</span>
              <span
                className={cn(
                  "w-16 rounded px-1.5 py-0.5 text-center text-[11px] font-semibold",
                  pass ? "bg-added/15 text-added" : "bg-removed/15 text-removed",
                )}
              >
                {pass ? (c.min === 3 && g === "AA Large" ? "Pass" : g) : "Fail"}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function DesignView() {
  const { spec, readOnly } = useModulePreview();
  const d = spec.design;
  const [mode, setMode] = useState<ColorMode>("light");
  const [hiddenPresets, setHiddenPresets] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    api
      .site()
      .then(({ site }) => live && setHiddenPresets(site.hiddenPresets))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  // Presets an admin turned off stay hidden, except the one this design already uses.
  const presets = DESIGN_PRESETS.filter((p) => p.id === d.presetId || !hiddenPresets.includes(p.id));
  const preset = findPreset(d.presetId);
  const failing = useMemo(
    () => (["light", "dark"] as const).reduce((n, m) => n + contrastChecks(d.colors[m]).filter((c) => c.ratio < c.min).length, 0),
    [d.colors],
  );
  const menuKey = spec.frontend.navigation.menu
    .map((id) => spec.frontend.pages.find((p) => p.id === id)?.name)
    .filter((x): x is string => Boolean(x))
    .join("\n");
  const { appName, pitch } = spec.requirements;
  const html = useMemo(
    () => previewHtml(d, mode, { appName, pitch, menu: menuKey ? menuKey.split("\n") : [] }),
    [d, mode, appName, pitch, menuKey],
  );
  const t = d.typography;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-6 pt-6 pb-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">Design</h1>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {preset ? preset.name : "Custom"} · {t.heading === t.body ? t.heading : `${t.heading} + ${t.body}`} ·{" "}
            {failing ? `${failing} contrast issue${failing === 1 ? "" : "s"}` : "Passes WCAG AA"}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" className="h-8" onClick={() => useUi.getState().setRightTab("code")}>
            <Code2 /> Theme code
          </Button>
          <Button onClick={() => useUi.getState().openExport()}>
            <Download /> Export theme
          </Button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto px-6 pb-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:overflow-hidden">
        <div className="flex flex-col gap-8 lg:min-h-0 lg:overflow-y-auto lg:pr-2">
          <section>
            <SectionTitle>Presets</SectionTitle>
            <div className="grid grid-cols-2 gap-2">
              {presets.map((p) => (
                <PresetCard key={p.id} id={p.id} active={d.presetId === p.id} readOnly={readOnly} />
              ))}
            </div>
          </section>

          <section>
            <SectionTitle action={<ModeSwitch mode={mode} onChange={setMode} />}>Colours</SectionTitle>
            <ul className="surface px-3 py-1.5">
              {COLOR_TOKENS.map((token) => (
                <ColorRow key={`${mode}-${token}-${d.colors[mode][token]}`} token={token} value={d.colors[mode][token]} mode={mode} readOnly={readOnly} />
              ))}
            </ul>
          </section>

          <ContrastTable design={d} mode={mode} readOnly={readOnly} />

          <section>
            <SectionTitle>Typography</SectionTitle>
            <div className="surface grid grid-cols-2 gap-3 p-4">
              <Field label="Headings">
                <Select value={t.heading} disabled={readOnly} onChange={(e) => run({ op: "setTypography", heading: e.target.value as Design["typography"]["heading"] }, "Change heading font")}>
                  {FONTS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Body">
                <Select value={t.body} disabled={readOnly} onChange={(e) => run({ op: "setTypography", body: e.target.value as Design["typography"]["body"] }, "Change body font")}>
                  {FONTS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Body size">
                <Select value={t.baseSize} disabled={readOnly} onChange={(e) => run({ op: "setTypography", baseSize: Number(e.target.value) }, "Change body size")}>
                  {Array.from({ length: 9 }, (_, i) => 12 + i).map((n) => (
                    <option key={n} value={n}>
                      {n}px
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Type scale">
                <Select value={t.scale} disabled={readOnly} onChange={(e) => run({ op: "setTypography", scale: Number(e.target.value) }, "Change type scale")}>
                  {!SCALES.some(([v]) => v === t.scale) && <option value={t.scale}>{t.scale}</option>}
                  {SCALES.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </section>

          <section>
            <SectionTitle>Shape</SectionTitle>
            <div className="surface grid grid-cols-2 gap-3 p-4">
              <div className="col-span-2">
                <RadiusSlider key={d.radius} radius={d.radius} readOnly={readOnly} />
              </div>
              <Field label="Density">
                <Select value={d.density} disabled={readOnly} onChange={(e) => run({ op: "setShape", density: e.target.value as Design["density"] }, "Change density")}>
                  {DENSITIES.map((x) => (
                    <option key={x} value={x}>
                      {DENSITY_LABEL[x]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Shadows">
                <Select value={d.shadow} disabled={readOnly} onChange={(e) => run({ op: "setShape", shadow: e.target.value as Design["shadow"] }, "Change shadows")}>
                  {SHADOWS.map((x) => (
                    <option key={x} value={x}>
                      {SHADOW_LABEL[x]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Components" className="col-span-2">
                <Select value={d.componentStyle} disabled={readOnly} onChange={(e) => run({ op: "setShape", componentStyle: e.target.value as Design["componentStyle"] }, "Change component style")}>
                  {COMPONENT_STYLES.map((x) => (
                    <option key={x} value={x}>
                      {STYLE_LABEL[x]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </section>
        </div>

        <section aria-label="Live preview" className="flex min-h-[560px] flex-col lg:min-h-0">
          <SectionTitle>{`Preview (${mode})`}</SectionTitle>
          <iframe
            title={`Preview of the app design in ${mode} mode`}
            sandbox=""
            srcDoc={html}
            className="min-h-0 w-full flex-1 rounded-lg border bg-white shadow-surface"
          />
        </section>
      </div>
    </div>
  );
}
