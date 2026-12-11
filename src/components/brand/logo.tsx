import { cn } from "@/lib/utils";

/**
 * Archly mark: a table card drawn as a dashed "draft" outline whose header
 * row is solid, i.e. a blueprint on its way from draft to shipped.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)}>
      <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--primary)" />
      <rect
        x="8"
        y="8.5"
        width="16"
        height="15"
        rx="2.5"
        fill="none"
        stroke="white"
        strokeWidth="1.8"
        strokeDasharray="2.6 2"
      />
      <path d="M8 11a2.5 2.5 0 0 1 2.5-2.5h11A2.5 2.5 0 0 1 24 11v2H8z" fill="white" />
      <path d="M11 17h10M11 20.2h6" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <LogoMark />
      <span>
        Arch<span className="text-primary">ly</span>
      </span>
    </span>
  );
}
