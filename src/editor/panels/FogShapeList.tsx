/** Every shape of a campaign's fog on a map, each with a way to take it away (R-71). */
import { useMemo } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Point } from "@/atlas/content/schema";
import type { CampaignMapV2, MapV2 } from "@/atlas/content/schemaV2";
import type { Mark } from "../canvas/MarkedShape";
import type { Command } from "../model/commands";
import { shareText } from "../model/fog";
import { fogShapes, removeFogShape, type FogShape } from "../model/fogShapes";
import { Group, Hint } from "./fields";

export function FogShapeList({
  map,
  fog,
  campaign,
  pinName,
  run,
  onMark,
  onLook,
}: {
  map: MapV2;
  fog: CampaignMapV2;
  campaign: string;
  pinName: (index: number) => string;
  run: (label: string, c: Command) => boolean;
  onMark: (m: Mark | null) => void;
  onLook: (points: Point[]) => void;
}) {
  const shapes = useMemo(() => fogShapes(map, fog), [map, fog]);
  if (shapes.length === 0) return null;
  const nameOf = (s: FogShape) => {
    const what = s.list === "reveals" ? "Revealed" : "Covered again";
    const [first, second, ...more] = s.pins.map(pinName);
    if (!first) return `${what}, ${shareText(s.share).toLowerCase()} of the map`;
    if (!second) return `${what} around ${first}`;
    return more.length === 0
      ? `${what}: ${first} and ${second}`
      : `${what}: ${first}, ${second} and ${more.length} more`;
  };
  return (
    <Group title="Shapes in the fog">
      <ul className="space-y-1">
        {shapes.map((s) => {
          const name = nameOf(s);
          const mark = { onFocus: () => onMark(s), onBlur: () => onMark(null) };
          return (
            <li
              key={`${s.list} ${s.index}`}
              className="flex items-center gap-1"
              onMouseEnter={() => onMark(s)}
              onMouseLeave={() => onMark(null)}
            >
              <button
                type="button"
                title="Show it on the map"
                onClick={() => onLook(s.points)}
                {...mark}
                className="min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {name}
              </button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                aria-label={
                  s.list === "reveals" ? `Put fog back: ${name}` : `Take this fog away: ${name}`
                }
                {...mark}
                onClick={() => {
                  onMark(null);
                  run(
                    s.list === "reveals" ? "Put fog back" : "Take fog away",
                    removeFogShape(campaign, map.id, s.list, s.index),
                  );
                }}
              >
                <Trash2 />
              </Button>
            </li>
          );
        })}
      </ul>
      <Hint>Point at one to see it on the map. The bin takes only that shape away.</Hint>
    </Group>
  );
}
