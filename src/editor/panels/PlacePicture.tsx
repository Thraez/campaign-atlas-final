/** Buttons that place a picture on its map: fit it, centre it, size it, nudge it (R-71). */
import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LayerV2, MapV2 } from "@/atlas/content/schemaV2";
import {
  asAdded,
  centred,
  fitHeight,
  fitWidth,
  imageSize,
  scaled,
  type Box,
} from "../model/placeLayer";
import { Hint, Problem } from "./fields";

const STEP = 1.05;
/** Map pixels, without and with Shift. */
const NUDGE = 1;
const FAR = 10;

const WAYS = [
  { key: "ArrowLeft", label: "Nudge left", icon: ArrowLeft, by: [-1, 0] },
  { key: "ArrowUp", label: "Nudge up", icon: ArrowUp, by: [0, -1] },
  { key: "ArrowDown", label: "Nudge down", icon: ArrowDown, by: [0, 1] },
  { key: "ArrowRight", label: "Nudge right", icon: ArrowRight, by: [1, 0] },
] as const;

export function PlacePicture({
  map,
  layer,
  url,
  onPlace,
}: {
  map: MapV2;
  layer: LayerV2;
  url: string;
  onPlace: (b: Partial<Box>) => boolean;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const nudge = (way: (typeof WAYS)[number], far: boolean) => {
    const k = far ? FAR : NUDGE;
    onPlace({ x: layer.x + way.by[0] * k, y: layer.y + way.by[1] * k });
  };
  const reset = async () => {
    try {
      const size = await imageSize(url);
      setProblem(null);
      onPlace(asAdded(map, size));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };
  const small = { size: "sm", variant: "secondary" } as const;
  const square = "h-8 w-8";
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Button {...small} onClick={() => onPlace(fitWidth(map, layer))}>
          Fit the width
        </Button>
        <Button {...small} onClick={() => onPlace(fitHeight(map, layer))}>
          Fit the height
        </Button>
        <Button {...small} onClick={() => onPlace(centred(map, layer))}>
          Centre it
        </Button>
        <Button {...small} onClick={() => void reset()}>
          Reset its place
        </Button>
      </div>
      <div className="flex items-center justify-between">
        <div
          role="group"
          aria-label="Nudge the picture"
          className="flex gap-1"
          onKeyDown={(e) => {
            const way = WAYS.find((w) => w.key === e.key);
            if (!way) return;
            e.preventDefault();
            nudge(way, e.shiftKey);
          }}
        >
          {WAYS.map((way) => (
            <Button
              key={way.key}
              size="icon"
              variant="secondary"
              className={square}
              aria-label={way.label}
              title={`${way.label} (hold Shift for more)`}
              onClick={(e) => nudge(way, e.shiftKey)}
            >
              <way.icon />
            </Button>
          ))}
        </div>
        <div role="group" aria-label="Size of the picture" className="flex gap-1">
          <Button
            size="icon"
            variant="secondary"
            className={square}
            aria-label="A little smaller"
            title="A little smaller"
            onClick={() => onPlace(scaled(layer, 1 / STEP))}
          >
            <Minus />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            className={square}
            aria-label="A little larger"
            title="A little larger"
            onClick={() => onPlace(scaled(layer, STEP))}
          >
            <Plus />
          </Button>
        </div>
      </div>
      {problem && <Problem>{problem}</Problem>}
      <Hint>An arrow moves it 1 pixel, or 10 with Shift. The arrow keys work there too.</Hint>
    </div>
  );
}
