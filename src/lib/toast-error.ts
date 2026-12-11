import { toast } from "sonner";
import { isPlanLimit, UPGRADE_URL } from "./project-api";

/**
 * Shows a failed request as a toast. A plan limit (HTTP 402) gets an Upgrade
 * button that opens Settings → Plan, so hitting a limit always says what to do next.
 */
export function toastError(e: unknown, fallback = "Something went wrong."): void {
  const message = e instanceof Error && e.message ? e.message : fallback;
  if (isPlanLimit(e)) {
    toast.error(message, {
      id: "plan-limit",
      duration: 10_000,
      action: { label: "Upgrade", onClick: () => window.location.assign(UPGRADE_URL) },
    });
    return;
  }
  toast.error(message);
}
