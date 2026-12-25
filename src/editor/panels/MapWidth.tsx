/** How wide a map is in the world, which gives its distances: in its own panel, and beside a route that needs it. */
import { useState } from "react";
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
  // Picked before there is a width to save it with.
  const [picked, setPicked] = useState("mi");
  const unit = hasScale(scale) ? scale.unitLabel : picked;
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
            unitLabel: unit,
          })
        }
      />
      <SelectField
        label="Unit"
        value={unit}
        options={units.map((u) => ({ value: u, label: u }))}
        onChange={(unitLabel) =>
          across === undefined ? setPicked(unitLabel) : onScale("Set unit", { ...scale, unitLabel })
        }
      />
    </div>
  );
}
