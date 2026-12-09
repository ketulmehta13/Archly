import { Building2, CalendarCheck, Handshake, LayoutTemplate, Newspaper, ShoppingCart } from "lucide-react";
import type { LucideProps } from "lucide-react";

const ICONS: Record<string, typeof Building2> = {
  saas: Building2,
  ecommerce: ShoppingCart,
  crm: Handshake,
  blog: Newspaper,
  booking: CalendarCheck,
};

export function TemplateIcon({ id, ...props }: { id: string } & LucideProps) {
  const Icon = ICONS[id] ?? LayoutTemplate;
  return <Icon aria-hidden {...props} />;
}
