/** Align (ADR-0006, E4 and E5): the numbers beside the handles on the canvas. */
import { Button } from "@/components/ui/button";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { AlignMode } from "../canvas/AlignLayer";
import type { Rect } from "../model/rect";
import { Group, Hint, NumberField, Panel } from "./fields";

const MATCH_STEPS = [
  "Click a place on this map that you also know on the map under it.",
  "Now click where that place belongs.",
  "Click a second place on this map, far from the first.",
  "Now click where the second place belongs.",
];

export function AlignPanel({
  map,
  parentName,
  rect,
  overlaps,
  mode,
  matchStep,
  opacity,
  onMode,
  onOpacity,
  onRect,
  onEnterZoom,
  onDone,
}: {
  map: MapV2;
  /** null: the map sits on the ocean. */
  parentName: string | null;
  rect: Rect;
  /** Names of ocean maps this one lies over. */
  overlaps: string[];
  mode: AlignMode;
  matchStep: number;
  opacity: number;
  onMode: (m: AlignMode) => void;
  onOpacity: (n: number) => void;
  onRect: (r: Rect) => boolean;
  onEnterZoom: (z: number) => boolean;
  onDone: () => void;
}) {
  const resize = (width: number | undefined) =>
    width !== undefined && width > 0
      ? onRect({ ...rect, width, height: (rect.height * width) / rect.width })
      : false;
  return (
    <Panel title={`Place ${map.name}`} onClose={onDone}>
      {mode === "match" ? (
        <div className="space-y-3">
          <p aria-live="polite" className="font-medium">
            {matchStep + 1} of 4. {MATCH_STEPS[matchStep]}
          </p>
          <Button variant="secondary" size="sm" onClick={() => onMode("drag")}>
            Cancel
          </Button>
        </div>
      ) : mode === "draw" ? (
        <div className="space-y-3">
          <p className="font-medium">Drag a rectangle where the map belongs.</p>
          <Button variant="secondary" size="sm" onClick={() => onMode("drag")}>
            Cancel
          </Button>
        </div>
      ) : (
        <>
          <Hint>
            Drag the map to move it, a corner to resize it, the round handle to turn it.
            {parentName !== null && " Hold Shift on a corner to stretch it."}
          </Hint>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onMode("match")}>
              Match two places
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onMode("draw")}>
              Draw it anew
            </Button>
          </div>
        </>
      )}
      <Group title={parentName === null ? "Place on the ocean" : `Place on ${parentName}`}>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="From the left"
            value={rect.x}
            onCommit={(x) => x !== undefined && onRect({ ...rect, x })}
          />
          <NumberField
            label="From the top"
            value={rect.y}
            onCommit={(y) => y !== undefined && onRect({ ...rect, y })}
          />
          <NumberField label="Width" value={rect.width} onCommit={resize} />
          <NumberField
            label="Turned (degrees)"
            value={rect.rotation}
            onCommit={(rotation) => rotation !== undefined && onRect({ ...rect, rotation })}
          />
        </div>
      </Group>
      {overlaps.length > 0 && (
        <Hint>
          It lies over {overlaps.join(", ")}. That is allowed; the map later in the list is drawn on
          top.
        </Hint>
      )}
      <Group title="See-through while placing">
        <input
          type="range"
          aria-label="How solid the map looks"
          min={0.2}
          max={1}
          step={0.05}
          value={opacity}
          onChange={(e) => onOpacity(Number(e.target.value))}
          className="w-full accent-primary"
        />
      </Group>
      {parentName !== null && (
        <Group title="Zooming in">
          <NumberField
            label={`Zoom on ${parentName} where this map opens`}
            value={map.enterZoom}
            onCommit={(z) => z !== undefined && onEnterZoom(z)}
          />
          <Hint>Higher means the viewer has to zoom in closer first.</Hint>
        </Group>
      )}
      <Button className="w-full" onClick={onDone}>
        Done
      </Button>
    </Panel>
  );
}
