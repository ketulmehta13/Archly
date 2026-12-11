import { z } from "zod";
import { idString } from "../common";

/**
 * Frontend: the screens of the app. Pages reference requirement roles and
 * backend endpoints by stable id; the navigation is a main menu (ordered page
 * ids) plus directed links between pages, drawn as the sitemap.
 */

export const FRAMEWORKS = ["next-app", "react-vite"] as const;
export type Framework = (typeof FRAMEWORKS)[number];
export const FRAMEWORK_LABEL: Record<Framework, string> = {
  "next-app": "Next.js App Router",
  "react-vite": "React + Vite",
};

export const DATA_WHEN = ["load", "action", "interval"] as const;
export type DataWhen = (typeof DATA_WHEN)[number];
export const DATA_WHEN_LABEL: Record<DataWhen, string> = {
  load: "On page load",
  action: "On user action",
  interval: "Polling",
};

const name = z.string().min(1).max(120);

export const componentSchema = z.strictObject({
  id: idString,
  name: z.string().min(1).max(80),
  /** Parent component id, or null for a top-level component of the page. */
  parentId: idString.nullable(),
});

export const dataNeedSchema = z.strictObject({
  endpointId: idString,
  when: z.enum(DATA_WHEN),
});

export const pageSchema = z.strictObject({
  id: idString,
  name,
  /** URL path, e.g. "/orders/[id]". */
  route: z.string().min(1).max(200),
  purpose: z.string().max(1000),
  /** Requirement role ids allowed to see the page; empty = public. */
  roles: z.array(idString).max(50),
  layoutId: idString.nullable(),
  components: z.array(componentSchema).max(200),
  data: z.array(dataNeedSchema).max(50),
});

export const layoutSchema = z.strictObject({
  id: idString,
  name,
  description: z.string().max(500),
});

export const navLinkSchema = z.strictObject({
  id: idString,
  from: idString,
  to: idString,
  label: z.string().max(80),
});

export const frontendSchema = z.strictObject({
  framework: z.enum(FRAMEWORKS),
  pages: z.array(pageSchema).max(300),
  layouts: z.array(layoutSchema).max(30),
  navigation: z.strictObject({
    /** Page ids in the main menu, in order. */
    menu: z.array(idString).max(50),
    links: z.array(navLinkSchema).max(1000),
  }),
});

export type UiComponent = z.infer<typeof componentSchema>;
export type DataNeed = z.infer<typeof dataNeedSchema>;
export type Page = z.infer<typeof pageSchema>;
export type Layout = z.infer<typeof layoutSchema>;
export type NavLink = z.infer<typeof navLinkSchema>;
export type Frontend = z.infer<typeof frontendSchema>;

export function emptyFrontend(): Frontend {
  return { framework: "next-app", pages: [], layouts: [], navigation: { menu: [], links: [] } };
}
