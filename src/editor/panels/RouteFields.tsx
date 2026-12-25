/** A route's settings, for one being drawn and one that is picked. */
import type { RouteMode } from "@/atlas/content/schema";
import type { RouteFields as Fields } from "../model/commands";
import { NO_SCALE } from "../model/scale";
import { ROUTE_COLOR } from "../canvas/MapItems";
import { ColorInput, Field, NumberField, SelectField, TextField } from "./fields";

const MODES: { value: RouteMode; label: string; perHour: Record<"mi" | "km", number> | null }[] = [
  { value: "foot", label: "On foot", perHour: { mi: 3, km: 5 } },
  { value: "horse", label: "On horseback", perHour: { mi: 5, km: 8 } },
  { value: "cart", label: "By cart", perHour: { mi: 2, km: 3 } },
  { value: "ship", label: "By ship", perHour: { mi: 4, km: 6 } },
  { value: "fly", label: "Flying", perHour: { mi: 8, km: 13 } },
  { value: "custom", label: "Other", perHour: null },
];

/** A usual speed for a way of travel, where the unit is one it is known in. */
export function usualSpeed(mode: RouteMode | undefined, unit: string): number | undefined {
  if (unit !== "mi" && unit !== "km") return undefined;
  return MODES.find((m) => m.value === mode)?.perHour?.[unit];
}

export function RouteFields({
  fields,
  unit,
  onChange,
  onNamed,
}: {
  fields: Fields;
  unit: string;
  onChange: (patch: Partial<Fields>) => boolean;
  /** Enter in the name's field. */
  onNamed?: (name: string) => void;
}) {
  return (
    <div className="space-y-3">
      <TextField
        label="Name"
        value={fields.name}
        onCommit={(name) => onChange({ name })}
        onEnter={onNamed}
      />
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Travel"
          value={fields.mode ?? "custom"}
          options={MODES}
          onChange={(v) => {
            const mode = v as RouteMode;
            // A speed the DM typed stays; a usual one follows the way of travel.
            const usual =
              fields.speed === undefined || fields.speed === usualSpeed(fields.mode, unit);
            onChange(usual ? { mode, speed: usualSpeed(mode, unit) } : { mode });
          }}
        />
        {unit !== NO_SCALE.unitLabel && (
          <NumberField
            label={`Speed (${unit} an hour)`}
            value={fields.speed}
            optional
            placeholder="Not set"
            onCommit={(speed) => onChange({ speed })}
          />
        )}
      </div>
      <div className="flex items-end gap-4">
        <Field label="Colour">
          {(id) => (
            <ColorInput
              id={id}
              value={fields.color}
              fallback={ROUTE_COLOR}
              onCommit={(color) => onChange({ color })}
            />
          )}
        </Field>
        <div className="w-20">
          <NumberField
            label="Thickness"
            value={fields.weight}
            optional
            placeholder="3"
            onCommit={(weight) => onChange({ weight })}
          />
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-primary"
            checked={!!fields.dashed}
            onChange={(e) => onChange({ dashed: e.target.checked || undefined })}
          />
          Dashed
        </label>
      </div>
    </div>
  );
}
