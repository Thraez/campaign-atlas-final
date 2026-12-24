/**
 * The atlas's maps as search rows, so a map is found by its name, with or
 * without a note of its own, and opens in one step from anywhere.
 *
 * PLAYER-SAFE: takes only maps the loaded atlas shows. A map under fog or
 * hidden from this campaign is not in `atlas.json` at all.
 */
import type { SearchIndexEntry } from "@/atlas/content/loader";
import type { AtlasProject } from "@/atlas/content/schema";
import { mapTrail } from "@/atlas/story/whereIs";

export interface MapEntry extends SearchIndexEntry {
  mapId: string;
  /** The maps around it ("Oskmark, Quessaly"), or null for one on the ocean. */
  where: string | null;
  /** Its frame is on the map in view. */
  onThisMap: boolean;
}

export function mapEntries(
  project: Pick<AtlasProject, "maps">,
  canOpen: (mapId: string) => boolean,
  mapInView: string | null,
): MapEntry[] {
  return project.maps
    .filter((m) => canOpen(m.id))
    .map((m) => ({
      // Apart from every note's id, which can be the same as its map's.
      id: `map:${m.id}`,
      mapId: m.id,
      title: m.name,
      type: "map",
      aliases: [],
      tags: [],
      where: mapTrail(project, m.id).slice(1, 3).join(", ") || null,
      onThisMap: mapInView !== null && m.parent === mapInView,
    }));
}
