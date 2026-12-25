/** How wide a map is in the world, which gives its distances: in its own panel, and beside a route that needs it. */
import type { MapScale } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import { hasScale, UNITS } from "../model/scale";
import { NumberField, SelectField } from "./fields";

export function MapWidth({
  map,
  onScale,
}: {
  map: Pick<MapV2, "width" | "scale">;
  onScale: (label: string, scale: MapScale) => boolean;
}) {
  const { width, scale } = map;
  const across = hasScale(scale) ? scale.unitsPerPixel * width : undefined;
  const units = [...new Set<string>([...UNITS, scale.unitLabel])].filter((u) => u !== "px");
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField
        label="Width of the map"
        value={across}
        placeholder="Not set"
        onCommit={(w) =>
          w !== undefined &&
          onScale("Set scale", {
            unitsPerPixel: w / width,
            unitLabel: hasScale(scale) ? scale.unitLabel : "mi",
          })
        }
      />
      <SelectField
        label="Unit"
        value={hasScale(scale) ? scale.unitLabel : "mi"}
        options={units.map((u) => ({ value: u, label: u }))}
        onChange={(unitLabel) =>
          // Without a width yet there is nothing to change the unit of.
          across !== undefined && onScale("Set unit", { ...scale, unitLabel })
        }
      />
    </div>
  );
}
