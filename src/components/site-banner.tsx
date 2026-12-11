import { ArrowRight, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { toPublicSite } from "@/core/site";
import { cn } from "@/lib/utils";
import { pageSettings } from "@/server/admin/settings";

/** The announcement admins set in Admin → Content (nothing when it's off or empty). */
export async function SiteBanner() {
  const { banner } = toPublicSite(await pageSettings());
  if (!banner) return null;
  const Icon = banner.tone === "warning" ? TriangleAlert : Info;
  const external = banner.href.startsWith("https://");
  return (
    <div
      role="status"
      className={cn(
        "flex min-h-9 items-center justify-center gap-2 border-b px-4 py-1.5 text-center text-[13px]",
        banner.tone === "warning" ? "border-modified/30 bg-modified/10" : "border-primary/20 bg-primary/5",
      )}
    >
      <Icon className={cn("size-4 shrink-0", banner.tone === "warning" ? "text-modified" : "text-primary")} aria-hidden />
      <span>{banner.text}</span>
      {banner.href &&
        (external ? (
          <a href={banner.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            Learn more <ArrowRight className="size-3.5" aria-hidden />
          </a>
        ) : (
          <Link href={banner.href} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            Learn more <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        ))}
    </div>
  );
}
