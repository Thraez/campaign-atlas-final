/** Why players don't get something, in the DM's words. Also for the publish check, so no runtime imports. */
import type { HiddenGround, ShipReason } from "@/atlas/content/resolveCampaign";

const WHY: Partial<Record<ShipReason, string>> = {
  visibility: "It is marked DM only for this campaign.",
  "unknown-state": "This campaign hasn't found this map yet.",
  "parent-hidden": "The map it sits in is hidden from this campaign.",
  "map-hidden": "Its map is hidden from this campaign.",
  "frame-fogged": "Fog covers its place on the map it sits in.",
  "frame-in-hidden-region": "It sits in an area hidden from this campaign.",
  fogged: "It is under fog.",
  "in-hidden-region": "It is in an area hidden from this campaign.",
  "note-hidden": "Its note is hidden from this campaign.",
  "link-hidden": "Its note is hidden from this campaign.",
  "region-hidden": "The area it goes with is hidden from this campaign.",
  "world-hidden": "This campaign sees no map of the note's world yet.",
  secret: "The note itself is DM only.",
  "stale-entry":
    "The note's own setting changed after this was chosen, so it stays hidden until you choose again.",
  entry: "It is set to DM only for this campaign.",
  "not-named": "This campaign hides every note until you show it here.",
  "orphan-entry": "An old setting for a note with almost the same id hides it.",
  "duplicate-id": "Something else has the same id.",
  "waypoint-hidden": "It passes through a pin hidden from this campaign.",
};

/** Why something isn't shown, in a sentence for the DM. `over`: the verdict's own, for a map. */
export const reason = (r: ShipReason, over?: HiddenGround) =>
  over ? onGround(over) : (WHY[r] ?? "Hidden from this campaign.");

/** A map kept out by what a map above it hides (R-124): where, and what the DM can do. */
function onGround({ mapName, area, picture, copy }: HiddenGround): string {
  const what =
    area === undefined
      ? `ground under fog on ${mapName}`
      : `${area} on ${mapName}, an area hidden from this campaign`;
  if (copy) {
    return `It wraps, and the copy beside it lies over ${what}. Turn off "East and west meet, as on a globe" in its settings, or move the map.`;
  }
  return picture
    ? `Its picture goes past its edge, over ${what}. Make the picture smaller, or move the map.`
    : `Part of it lies over ${what}. Move it off, or show that ground.`;
}
