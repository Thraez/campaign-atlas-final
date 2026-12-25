/** How a map looks and sounds as a whole: background, grid, wrapping, sound (R-66). */
import type { GridOverlay } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { MapPatch } from "../model/commands";
import { gridColor, readGridColor } from "../model/gridColor";
import {
  CheckField,
  ColorField,
  ColorInput,
  Field,
  Group,
  Hint,
  NumberField,
  RangeField,
  SelectField,
} from "./fields";

const SEA = "#18313f";
export const DEFAULT_VOLUME = 0.6;

export function MapSettings({
  map,
  update,
}: {
  map: MapV2;
  update: (label: string, patch: MapPatch) => boolean;
}) {
  const { grid, soundscape } = map;
  const gridOn = !!grid && grid.enabled !== false;
  const { hex, alpha } = readGridColor(grid?.color);
  const setGrid = (patch: Partial<GridOverlay>) =>
    update("Change the grid", {
      grid: {
        kind: "square",
        size: Math.max(1, Math.round(Math.max(map.width, map.height) / 40)),
        ...grid,
        ...patch,
      },
    });
  return (
    <>
      <Group title="Around the map">
        <ColorField
          label="Colour of the water"
          value={map.oceanColor}
          fallback={SEA}
          onCommit={(oceanColor) => update("Colour the water", { oceanColor })}
        />
        <CheckField
          label="East and west meet, as on a globe"
          checked={!!map.wrapX}
          onChange={(on) => update("Change wrapping", { wrapX: on || undefined })}
        />
      </Group>
      <Group title="Grid">
        <CheckField
          label="Show a grid"
          checked={gridOn}
          onChange={(enabled) => setGrid({ enabled })}
        />
        {gridOn && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                label="Cells"
                value={grid.kind}
                options={[
                  { value: "square", label: "Squares" },
                  { value: "hex", label: "Hexes" },
                ]}
                onChange={(kind) => setGrid({ kind: kind as GridOverlay["kind"] })}
              />
              <NumberField
                label={grid.kind === "hex" ? "Side (pixels)" : "Size (pixels)"}
                value={grid.size}
                onCommit={(size) => size !== undefined && setGrid({ size })}
              />
            </div>
            <Field label="Colour of the lines">
              {(id) => (
                <ColorInput
                  id={id}
                  value={hex}
                  fallback="#ffffff"
                  onCommit={(v) => setGrid({ color: gridColor(v, alpha) })}
                />
              )}
            </Field>
            <RangeField
              label="Strength of the lines"
              value={alpha}
              onCommit={(a) => setGrid({ color: gridColor(hex, a) })}
            />
          </>
        )}
      </Group>
      <Group title="Sound">
        <CheckField
          label="Play the sounds of this map"
          checked={soundscape?.enabled !== false}
          onChange={(enabled) =>
            update("Change the sound", { soundscape: { ...soundscape, enabled } })
          }
        />
        <RangeField
          label="Volume"
          value={soundscape?.masterGain ?? DEFAULT_VOLUME}
          onCommit={(masterGain) =>
            update("Change the volume", { soundscape: { ...soundscape, masterGain } })
          }
        />
        <Hint>A player can always turn the sound off.</Hint>
      </Group>
    </>
  );
}
