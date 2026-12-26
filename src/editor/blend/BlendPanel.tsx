/** Blending one picture into the sea (R-122): one switch, and the rest under "More". */
import { RotateCcw, Spline, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BlendV2, LayerV2 } from "@/atlas/content/schemaV2";
import { blendRecipe } from "../../../scripts/atlas/ocean/recipe";
import type { Mark } from "../canvas/MarkedShape";
import {
  blendIntoSea,
  keepIn,
  leftOutShapes,
  newerSea,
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
const SETTINGS: readonly Setting[] = ["trim", "fade", "coast", "glow", "land"];

export function BlendPanel({
  mapId,
  layer,
  run,
  onDraw,
  onMark,
}: {
  mapId: string;
  layer: LayerV2;
  run: (label: string, c: Command) => boolean;
  onDraw: () => void;
  onMark: (mark: Mark | null) => void;
}) {
  const tools = useBlendTools();
  const { blend } = layer;
  const shown = blend && tools.picture(mapId, layer.id);
  return (
    <div className="space-y-2">
      <CheckField
        label="Blend into the sea"
        checked={!!blend}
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
            ? "Its land stays, and its sea becomes one with the ocean."
            : shown?.busy
              ? "Working on it."
              : "The picture's file stays as it is."}
        </p>
      )}
      {blend && (
        <Fold title="More">
          <Settings
            mapId={mapId}
            layer={layer}
            blend={blend}
            run={run}
            onDraw={onDraw}
            onMark={onMark}
          />
        </Fold>
      )}
    </div>
  );
}

function Settings({
  mapId,
  layer,
  blend,
  run,
  onDraw,
  onMark,
}: {
  mapId: string;
  layer: LayerV2;
  blend: BlendV2;
  run: (label: string, c: Command) => boolean;
  onDraw: () => void;
  onMark: (mark: Mark | null) => void;
}) {
  const { tryPicture } = useBlendTools();
  const now = blendRecipe(blend);
  const layerId = layer.id;
  const first = now.engine === 1;
  const slider = (key: Setting) => ({
    value: now[key],
    onMove: (v: number | null) =>
      tryPicture(v === null ? null : { mapId, layerId, blend: { ...blend, [key]: v } }),
    onCommit: (v: number) =>
      void run("Change how it blends", setBlend(mapId, layerId, { [key]: v })),
  });
  const shapes = leftOutShapes(layer);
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
        {...slider("trim")}
      />
      <BlendSlider
        label={first ? "How softly it fades" : "How far out the water gets deep"}
        max={0.5}
        step={0.01}
        {...slider("fade")}
      />
      <BlendSlider
        label="How wide and rough the coast is"
        max={1}
        step={0.05}
        {...slider("coast")}
      />
      <BlendSlider label="Light along the coast" max={1} step={0.05} {...slider("glow")} />
      <BlendSlider
        label="How blue the sea is"
        max={MOST_BLUE}
        step={1}
        say={String}
        {...slider("land")}
      />
      <Hint>
        Is some of the sea cut out like land? Then make it less blue. Is some of the land gone? Then
        make it bluer.
      </Hint>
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
      {SETTINGS.some((key) => blend[key] !== undefined) && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={() => run("Usual settings", usualBlend(mapId, layerId))}
        >
          <RotateCcw /> Back to the usual settings
        </Button>
      )}
    </>
  );
}
