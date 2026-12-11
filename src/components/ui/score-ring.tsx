import { cn } from "@/lib/utils";

/** Text colour for a 0–100 score: green when ready, amber when it needs work, muted at the start. */
export const scoreTone = (score: number) =>
  score >= 85 ? "text-added" : score >= 65 ? "text-primary" : score >= 40 ? "text-modified" : "text-muted-foreground";

/** A progress ring for a 0–100 health score, coloured by `scoreTone`. */
export function ScoreRing({ score, size = 20, stroke = 2.5, className }: { score: number; size?: number; stroke?: number; className?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cn("-rotate-90", scoreTone(score), className)} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, score)) / 100)}
        className="transition-[stroke-dashoffset] duration-300"
      />
    </svg>
  );
}
