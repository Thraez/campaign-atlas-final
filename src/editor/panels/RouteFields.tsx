/** A route's settings, for one being drawn and one that is picked. */
import type { RouteMode } from "@/atlas/content/schema";
import type { RouteFields as Fields } from "../model/commands";
import { ROUTE_COLOR } from "../canvas/MapItems";
import { Field, NumberField, SelectField, TextField } from "./fields";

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
}: {
  fields: Fields;
  unit: string;
  onChange: (patch: Partial<Fields>) => boolean;
}) {
  return (
    <div className="space-y-3">
      <TextField label="Name" value={fields.name} onCommit={(name) => onChange({ name })} />
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Travel"
          value={fields.mode ?? "custom"}
          options={MODES}
          onChange={(v) => {
            const mode = v as RouteMode;
            // A speed the DM typed stays; a usual one follows the way of travel.
            const usual = fields.speed === usualSpeed(fields.mode, unit);
            onChange(usual ? { mode, speed: usualSpeed(mode, unit) } : { mode });
          }}
        />
        <NumberField
          label={`Speed (${unit} an hour)`}
          value={fields.speed}
          optional
          placeholder="Not set"
          onCommit={(speed) => onChange({ speed })}
        />
      </div>
      <div className="flex items-end gap-4">
        <Field label="Colour">
          {(id) => (
            <ColorInput
              id={id}
              value={fields.color ?? ROUTE_COLOR}
              onCommit={(color) => onChange({ color })}
            />
          )}
        </Field>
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

/** A colour well that reports when it closes, not for every shade passed on the way. */
function ColorInput({
  id,
  value,
  onCommit,
}: {
  id: string;
  value: string;
  onCommit: (v: string) => void;
}) {
  return (
    <input
      key={value}
      id={id}
      type="color"
      defaultValue={/^#[0-9a-f]{6}$/i.test(value) ? value : ROUTE_COLOR}
      ref={(el) => {
        // React's onChange is the browser's `input`; `change` fires once, at the end.
        if (el) el.onchange = () => onCommit(el.value);
      }}
      className="h-9 w-14 cursor-pointer rounded-md border border-input bg-background p-1"
    />
  );
}
