/** Align (ADR-0006, E4 and E5): the numbers beside the handles on the canvas. */
import { Button } from "@/components/ui/button";
import type { NameSide } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { AlignMode } from "../canvas/AlignLayer";
import type { Rect } from "../model/rect";
import { hasScale, widthByParent } from "../model/scale";
import type { Stacking } from "../model/stacking";
import { Group, Hint, NumberField, Panel, SelectField } from "./fields";

const MATCH_STEPS = [
  "Click a place on this map that you also know on the map under it.",
  "Now click where that place belongs.",
  "Click a second place on this map, far from the first.",
  "Now click where the second place belongs.",
];

/** A shorter side in px of the map round it: under the first players hardly see it; under the second that map is blurred where it opens. */
const HARDLY_SEEN = 6;
const SMALL = 56;

const OVER = "over";
const NAME_PLACES: readonly { value: NameSide | typeof OVER; label: string }[] = [
  { value: OVER, label: "Over its middle" },
  { value: "above", label: "Above it" },
  { value: "below", label: "Below it" },
  { value: "left", label: "Left of it" },
  { value: "right", label: "Right of it" },
];

/** What to say of a place that is small on the map round it. */
function smallPlace(rect: Rect, parent: string): string | null {
  const side = Math.min(rect.width, rect.height);
  if (side >= SMALL) return null;
  const instead = `Make it bigger, or put a map of the region between it and ${parent}.`;
  return side < HARDLY_SEEN
    ? `Very small: players can hardly find it or press it. ${instead}`
    : `Small: ${parent} is blurred by the time players are in here. ${instead}`;
}

export function AlignPanel({
  map,
  parent,
  rect,
  stacking,
  mode,
  matchStep,
  opacity,
  onMode,
  onOpacity,
  onRect,
  onEnterZoom,
  onNameSide,
  onScale,
  onStack,
  onDone,
}: {
  map: MapV2;
  /** null: the map sits on the ocean. */
  parent: MapV2 | null;
  rect: Rect;
  /** Maps beside it that it overlaps. */
  stacking: Stacking;
  mode: AlignMode;
  matchStep: number;
  opacity: number;
  onMode: (m: AlignMode) => void;
  onOpacity: (n: number) => void;
  onRect: (r: Rect) => boolean;
  onEnterZoom: (z: number) => boolean;
  onNameSide: (side: NameSide | undefined) => boolean;
  onScale: (scale: MapV2["scale"]) => boolean;
  onStack: (to: "front" | "back") => void;
  onDone: () => void;
}) {
  const { over, under } = stacking;
  const parentName = parent && parent.name;
  const guess = parent && !hasScale(map.scale) ? widthByParent(rect, parent) : null;
  const small = parent && smallPlace(rect, parent.name);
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
              Draw its place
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
        <div aria-live="polite">{small && <Hint>{small}</Hint>}</div>
      </Group>
      {parentName !== null && (
        <Group title="Its name">
          <SelectField
            label={`Where its name stands on ${parentName}`}
            value={map.nameSide ?? OVER}
            options={NAME_PLACES}
            onChange={(v) => onNameSide(v === OVER ? undefined : (v as NameSide))}
          />
          <Hint>
            For a name painted on {parentName} that it would cover. You see it once you press Done
            and zoom out. The name of a pin on the map stays at the pin.
          </Hint>
        </Group>
      )}
      {guess && (
        <Group title="How wide it is, for distances">
          <p>
            About {guess.across} {guess.unit} wide by the map round it.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              onScale({ unitsPerPixel: guess.across / map.width, unitLabel: guess.unit })
            }
          >
            Use it
          </Button>
          <Hint>Towns are often drawn larger than they are. You can set it later.</Hint>
        </Group>
      )}
      {(over.length > 0 || under.length > 0) && (
        <Group title="Where maps overlap">
          <p aria-live="polite">
            {over.length > 0 && `It lies over ${over.join(", ")}. `}
            {under.length > 0 && `It lies under ${under.join(", ")}.`}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={under.length === 0}
              onClick={() => onStack("front")}
            >
              Bring to front
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={over.length === 0}
              onClick={() => onStack("back")}
            >
              Send to back
            </Button>
          </div>
          <Hint>
            The map on top is the one players open there. While you place it, it is drawn over the
            others.
          </Hint>
        </Group>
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
