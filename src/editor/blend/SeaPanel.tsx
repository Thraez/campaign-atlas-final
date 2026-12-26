/** The ocean's own colour, and how far the maps' colours reach into it (R-122). */
import type { OceanV2 } from "@/atlas/content/schemaV2";
import { seaRecipe } from "../../../scripts/atlas/ocean/recipe";
import { setSea } from "../model/blend";
import type { Command } from "../model/commands";
import { Choice, ColorInput, Field, Fold, Hint, Problem } from "../panels/fields";
import { BlendSlider } from "./BlendSlider";
import { useBlendTools } from "./useBlend";

/** The sea when nothing says another colour. */
const PLAIN_SEA = "#18313f";

export function SeaPanel({
  ocean,
  blended,
  flows,
  run,
}: {
  ocean: OceanV2;
  /** Some picture is blended into the sea. */
  blended: boolean;
  /** Some of them the first way, whose colours flow out. */
  flows: boolean;
  run: (label: string, c: Command) => boolean;
}) {
  const { trySea, seaColor, seaProblem } = useBlendTools();
  const { reach, color } = seaRecipe(ocean);
  const setColor = (c: string | undefined) => run("Change the sea", setSea({ color: c }));
  return (
    <Fold title="Colour of the sea">
      <Choice
        label="Where the colour comes from"
        value={color ? "own" : "maps"}
        options={[
          { value: "maps", label: "From the maps" },
          { value: "own", label: "I choose it" },
        ]}
        onChange={(v) => {
          if (v === "maps") return color && setColor(undefined);
          if (!color) setColor(seaColor ?? PLAIN_SEA);
        }}
      />
      {color && (
        <Field label="Its colour">
          {(id) => (
            <ColorInput id={id} value={ocean.color} fallback={PLAIN_SEA} onCommit={setColor} />
          )}
        </Field>
      )}
      {flows ? (
        <BlendSlider
          label="How far the maps' colours reach"
          value={reach}
          max={1}
          step={0.05}
          onMove={(v) => trySea(v === null ? null : { ...ocean, reach: v })}
          onCommit={(v) => void run("Change the sea", setSea({ reach: v }))}
        />
      ) : blended ? (
        <Hint>
          How far the pale water goes out from a coast is set on the map: open it, press Its picture
          and look under More.
        </Hint>
      ) : (
        <Hint>
          No map gives the sea its colour yet. Open a map, press Its picture and tick Blend into the
          sea.
        </Hint>
      )}
      {seaProblem && <Problem>{seaProblem} The sea shows its last colour.</Problem>}
    </Fold>
  );
}
