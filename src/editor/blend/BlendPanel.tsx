/**
 * What one picture does at its edge: blend into the sea (R-122) or, inside another map, fade into
 * that one (R-125). A switch each, one at a time, and the rest under "More".
 */
import { Droplets, RotateCcw, Spline, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BlendV2, LayerV2 } from "@/atlas/content/schemaV2";
import { blendRecipe, landRecipe, type LandRecipe } from "../../../scripts/atlas/ocean/recipe";
import type { Mark } from "../canvas/MarkedShape";
import {
  blendIntoSea,
  fadeIntoMap,
  keepIn,
  leftOutShapes,
  newerSea,
  showSea,
  setBlend,
  usualBlend,
  type BlendSettings,
} from "../model/blend";
import type { Command } from "../model/commands";
import { CheckField, Fold, Group, Hint, Problem } from "../panels/fields";
import { BlendSlider } from "./BlendSlider";
import { useBlendTools } from "./useBlend";

/** In whole steps: how much bluer than red the sea has to be. */
const MOST_BLUE = 60;

type Setting = keyof BlendSettings;
type Slider = Exclude<Setting, "land">;
const SETTINGS: readonly Setting[] = ["trim", "fade", "coast", "glow", "land"];

export function BlendPanel({
  mapId,
  inside = false,
  layer,
  run,
  onDraw,
  onSea,
  onMark,
}: {
  mapId: string;
  /** The map lies inside another. */
  inside?: boolean;
  layer: LayerV2;
  run: (label: string, c: Command) => boolean;
  onDraw: () => void;
  onSea: () => void;
  onMark: (mark: Mark | null) => void;
}) {
  const tools = useBlendTools();
  const { blend } = layer;
  const land = blend ? landRecipe(blend) : null;
  const shown = blend && tools.picture(mapId, layer.id);
  return (
    <div className="space-y-2">
      {(inside || land) && (
        <CheckField
          label="Fade its edge into the map round it"
          checked={!!land}
          onChange={(on) =>
            run(on ? "Fade the edge" : "Stop fading the edge", fadeIntoMap(mapId, layer.id, on))
          }
        />
      )}
      <CheckField
        label="Blend into the sea"
        checked={!!blend && !land}
        onChange={(on) =>
          run(
            on ? "Blend into the sea" : "Stop blending into the sea",
            blendIntoSea(mapId, layer.id, on),
          )
        }
      />
      {shown?.problem ? (
        <>
          <Problem>{shown.problem} You see the picture as it was.</Problem>
          <Button variant="secondary" size="sm" onClick={tools.retry}>
            Try again
          </Button>
        </>
      ) : (
        // Said once it is on: before that there is nothing to follow.
        <p role={blend && "status"} className="text-xs text-muted-foreground">
          {!blend
            ? inside
              ? "Fade it for a town on land. The sea is for an island."
              : "Its land stays, and its sea becomes one with the ocean."
            : shown?.busy
              ? "Working on it."
              : "The picture's file stays as it is."}
        </p>
      )}
      {blend && (
        <Fold title="More">
          {land ? (
            <LandSettings mapId={mapId} layer={layer} blend={blend} now={land} run={run} />
          ) : (
            <SeaSettings mapId={mapId} layer={layer} blend={blend} run={run} onSea={onSea} />
          )}
          <LeftOut mapId={mapId} layer={layer} run={run} onDraw={onDraw} onMark={onMark} />
          {SETTINGS.some((key) => blend[key] !== undefined) && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => run("Usual settings", usualBlend(mapId, layer.id))}
            >
              <RotateCcw /> Back to the usual settings
            </Button>
          )}
        </Fold>
      )}
    </div>
  );
}

interface Part {
  mapId: string;
  layer: LayerV2;
  run: (label: string, c: Command) => boolean;
}

/** What a slider needs: it shows what it passes, and saves where it is let go. */
function useSlider({ mapId, layer, blend, run }: Part & { blend: BlendV2 }, label: string) {
  const { tryPicture } = useBlendTools();
  const layerId = layer.id;
  return <K extends Slider | "land">(key: K, value: number) => ({
    value,
    onMove: (v: number | null) =>
      tryPicture(v === null ? null : { mapId, layerId, blend: { ...blend, [key]: v } }),
    onCommit: (v: number) => void run(label, setBlend(mapId, layerId, { [key]: v })),
  });
}

function LandSettings({ now, ...part }: Part & { blend: BlendV2; now: LandRecipe }) {
  const slider = useSlider(part, "Change how it fades");
  return (
    <>
      <BlendSlider label="How wide" max={0.3} step={0.01} {...slider("fade", now.fade)} />
      <BlendSlider label="How uneven" max={1} step={0.05} {...slider("coast", now.coast)} />
      <BlendSlider label="Cut off the border" max={0.3} step={0.01} {...slider("trim", now.trim)} />
      <Hint>Cut the border off when the picture has a frame. It fades from there.</Hint>
    </>
  );
}

function SeaSettings({ onSea, ...part }: Part & { blend: BlendV2; onSea: () => void }) {
  const { mapId, layer, blend, run } = part;
  const now = blendRecipe(blend);
  const layerId = layer.id;
  const first = now.engine === 1;
  const slider = useSlider(part, "Change how it blends");
  return (
    <>
      {first && (
        <Group title="The first kind of sea">
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => run("Use the softer sea", newerSea(mapId, layerId))}
          >
            Use the softer sea
          </Button>
          <Hint>
            The water is painted anew and goes evenly from the shore to the deep. The shapes you
            left out stay.
          </Hint>
        </Group>
      )}
      <BlendSlider
        label="How much of its edge to leave out"
        max={0.3}
        step={0.01}
        {...slider("trim", now.trim)}
      />
      <BlendSlider
        label={first ? "How softly it fades" : "How far out the water gets deep"}
        max={0.5}
        step={0.01}
        {...slider("fade", now.fade)}
      />
      <BlendSlider
        label="How wide and rough the coast is"
        max={1}
        step={0.05}
        {...slider("coast", now.coast)}
      />
      <BlendSlider
        label="Light along the coast"
        max={1}
        step={0.05}
        {...slider("glow", now.glow)}
      />
      {now.land !== "auto" && (
        <>
          <BlendSlider
            label="How blue the sea is"
            max={MOST_BLUE}
            step={1}
            say={String}
            {...slider("land", now.land)}
          />
          <Hint>
            Is some of the sea cut out like land? Then make it less blue. Is some of the land gone?
            Then make it bluer.
          </Hint>
        </>
      )}
      {!first && (
        <Group title="The sea in the picture">
          <Button variant="outline" size="sm" className="w-full" onClick={onSea}>
            <Droplets /> Click on the sea
          </Button>
          {blend.sea && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => run("Find the sea without clicks", showSea(mapId, layerId, []))}
            >
              Forget the clicks
            </Button>
          )}
          <Hint>
            It is found by its colour. Is some of the sea cut out like land, or some of the land
            gone? Then show where the sea is.
          </Hint>
        </Group>
      )}
    </>
  );
}

function LeftOut({
  mapId,
  layer,
  run,
  onDraw,
  onMark,
}: Part & { onDraw: () => void; onMark: (mark: Mark | null) => void }) {
  const layerId = layer.id;
  const shapes = leftOutShapes(layer);
  return (
    <Group title="Left out">
      {shapes.length > 0 && (
        <ul className="space-y-1">
          {shapes.map((points, i) => (
            <li
              key={i}
              className="flex items-center gap-1 rounded pl-2 hover:bg-secondary"
              onMouseEnter={() => onMark({ points })}
              onMouseLeave={() => onMark(null)}
            >
              <span className="min-w-0 flex-1">Shape {i + 1}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={`Put shape ${i + 1} back in the picture`}
                title={`Put shape ${i + 1} back in the picture`}
                onFocus={() => onMark({ points })}
                onBlur={() => onMark(null)}
                onClick={() => {
                  onMark(null);
                  run("Put a shape back", keepIn(mapId, layerId, i));
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" size="sm" className="w-full" onClick={onDraw}>
        <Spline /> Draw a shape to leave out
      </Button>
      <Hint>For a title, a legend or a compass painted in the picture.</Hint>
    </Group>
  );
}
