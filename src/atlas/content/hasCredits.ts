import type { AtlasProject } from "@/atlas/content/schema";
import { creditsForView } from "@/atlas/map/viewCredits";

/** True when the Credits page has something to show, so a page can leave out its links. */
export function hasCredits(project: AtlasProject): boolean {
  const { credits, assetCredits } = creditsForView(project, null);
  if (credits?.page === false) return false;
  return (
    project.entities.some((e) => e.credit) ||
    (!!project.ocean && Object.keys(assetCredits ?? {}).length > 0)
  );
}
