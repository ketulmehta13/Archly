import { Info } from "lucide-react";

/** Shown above an answer that came from the offline drafter because the AI budget ran out. */
export function BudgetNotice({ text }: { text: string }) {
  return (
    <p
      role="status"
      className="mb-1.5 flex gap-1.5 rounded-md border border-modified/40 bg-modified/10 px-2.5 py-1.5 text-xs text-modified"
    >
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {text}
    </p>
  );
}
