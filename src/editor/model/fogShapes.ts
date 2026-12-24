/** The shapes a campaign's fog on a map is made of, one by one. */
import type { Point } from "@/atlas/content/schema";
import type { CampaignMapV2, MapV2 } from "@/atlas/content/schemaV2";
import { pointInOrOnPolygon } from "@/atlas/geometry/polygon";
import { CommandError, withCampaignMap, type Command } from "./commands";
import { litShare } from "./fog";

export type FogList = "reveals" | "conceals";

export interface FogShape {
  list: FogList;
  index: number;
  points: Point[];
  /** Its size, as a share of the map. */
  share: number;
  /** Pins of the map inside it. */
  pins: number[];
}

/** Of each kind the largest first: that is the one the DM looks for. */
export function fogShapes(map: MapV2, fog: Partial<CampaignMapV2>): FogShape[] {
  const read = (list: FogList) =>
    (fog[list] ?? [])
      .map((points, index): FogShape => ({
        list,
        index,
        points,
        share: litShare({ reveals: [points] }, map),
        pins: (map.pins ?? []).flatMap((p, i) => (pointInOrOnPolygon(p.x, p.y, points) ? [i] : [])),
      }))
      .sort((a, b) => b.share - a.share);
  return [...read("reveals"), ...read("conceals")];
}

export const removeFogShape =
  (campaign: string, mapId: string, list: FogList, index: number): Command =>
  (set) =>
    withCampaignMap(set, campaign, mapId, (old) => {
      if (!old?.[list]?.[index]) throw new CommandError("That shape is gone.");
      return { ...old, [list]: old[list]!.filter((_, i) => i !== index) };
    });
