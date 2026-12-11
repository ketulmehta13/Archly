import { cn } from "@/lib/utils";

/**
 * Archly mark: an "A" drawn as an architect's arch. The legs are solid and the
 * crossbar is still a dashed "draft" line, i.e. a blueprint on its way from
 * draft to built. Same tile, colours and stroke style as before the rename.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)}>
      <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--primary)" />
      <path
        d="M9.5 23.5 16 8.5l6.5 15"
        fill="none"
        stroke="white"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M12 18.5h8" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="2.2 1.8" />
      <circle cx="16" cy="8.5" r="1.6" fill="white" />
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
