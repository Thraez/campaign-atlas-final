import type { AtlasProject } from "./schema";

/** What a page calls the loaded atlas: its campaign (v2), else its first world. */
export function atlasName(project: Pick<AtlasProject, "campaign" | "worlds">): string {
  return project.campaign?.name ?? project.worlds[0]?.name ?? "Atlas";
}
