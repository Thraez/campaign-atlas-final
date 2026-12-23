import type { AtlasProject } from "./schema";

/** Whether the Timeline has anything on it. Links to it stay away when not. */
export function hasDatedEntries(project: Pick<AtlasProject, "entities">): boolean {
  return project.entities.some((e) => typeof e.dateValue === "number");
}
