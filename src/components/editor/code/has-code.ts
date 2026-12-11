import type { ModuleId } from "@/core/modules/common";

/**
 * Modules with a Code tab of generated files (the database has its own).
 * Kept apart from the code panels so the editor can lazy-load them (Monaco and the generators).
 */
export const MODULES_WITH_CODE: readonly ModuleId[] = ["backend", "frontend", "design"];

export const hasModuleCode = (m: ModuleId) => MODULES_WITH_CODE.includes(m);
