import { z } from "zod";
import { idString } from "../common";

/**
 * Requirements: what the app is, who uses it and what it must do. Features
 * carry a priority (MVP / later) and a rough complexity, which drive the
 * build-time estimate and the "MVP feature not covered" consistency check.
 */

export const PRIORITIES = ["mvp", "later"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const COMPLEXITIES = ["small", "medium", "large"] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

export const NOTE_CATEGORIES = ["performance", "security", "accessibility", "reliability", "compliance", "other"] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];

const name = z.string().min(1).max(120);
const text = z.string().max(2000);

export const featureSchema = z.strictObject({
  id: idString,
  name,
  description: text,
  priority: z.enum(PRIORITIES),
  complexity: z.enum(COMPLEXITIES),
});

export const roleSchema = z.strictObject({
  id: idString,
  name,
  description: text,
});

export const storySchema = z.strictObject({
  id: idString,
  roleId: idString,
  want: z.string().min(1).max(500),
  soThat: z.string().max(500),
  featureId: idString.nullable(),
});

export const noteSchema = z.strictObject({
  id: idString,
  category: z.enum(NOTE_CATEGORIES),
  text: z.string().min(1).max(1000),
});

export const requirementsSchema = z.strictObject({
  appName: z.string().max(120),
  pitch: z.string().max(300),
  features: z.array(featureSchema).max(300),
  roles: z.array(roleSchema).max(50),
  stories: z.array(storySchema).max(500),
  notes: z.array(noteSchema).max(100),
});

export type Feature = z.infer<typeof featureSchema>;
export type Role = z.infer<typeof roleSchema>;
export type Story = z.infer<typeof storySchema>;
export type Note = z.infer<typeof noteSchema>;
export type Requirements = z.infer<typeof requirementsSchema>;

export function emptyRequirements(): Requirements {
  return { appName: "", pitch: "", features: [], roles: [], stories: [], notes: [] };
}
