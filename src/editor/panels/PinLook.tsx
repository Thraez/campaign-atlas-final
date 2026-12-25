/** How a pin looks: what its note's kind gives it, or what the DM picks instead (R-66). */
import type { PinV2 } from "@/atlas/content/schemaV2";
import {
  defaultPresetForType,
  diffPinOverride,
  PIN_PRESETS,
  resolvePinStyle,
  type PinLabelMode,
  type PinOverride,
  type PinPresetId,
  type PinShape,
} from "@/atlas/pins/presets";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import { Button } from "@/components/ui/button";
import { typeName } from "../model/typeName";
import { ColorInput, Field, Fold, Hint, NumberField, SelectField } from "./fields";

const SHAPES: { value: PinShape; label: string }[] = [
  { value: "teardrop", label: "Drop" },
  { value: "circle", label: "Circle" },
  { value: "square", label: "Square" },
  { value: "diamond", label: "Diamond" },
  { value: "shield", label: "Shield" },
  { value: "star", label: "Star" },
];
const LABELS: { value: PinLabelMode; label: string }[] = [
  { value: "auto", label: "When there is room" },
  { value: "always", label: "Always" },
  { value: "hover", label: "When pointed at" },
  { value: "never", label: "Never" },
];

export function PinLook({
  pin,
  type,
  onStyle,
}: {
  pin: PinV2;
  /** The note's kind. */
  type: string | undefined;
  /** undefined: back to what the kind gives. */
  onStyle: (style: PinOverride | undefined) => boolean;
}) {
  const own = pin.pin as PinOverride | undefined;
  const style = resolvePinStyle(type, own);
  const usual = defaultPresetForType(type);
  const change = (patch: PinOverride) =>
    onStyle(diffPinOverride(type, { ...own, preset: own?.preset ?? usual, ...patch }));
  return (
    <Fold title="Look">
      <SelectField
        label="Kind"
        value={own?.preset ?? usual}
        options={Object.values(PIN_PRESETS).map((p) => ({
          value: p.id,
          // By the note's own kind: several kinds have the look of one of these.
          label:
            p.id === usual && type ? `${typeName(type)} (from its note)` : playerTypeLabel(p.label),
        }))}
        // Another kind brings its own look.
        onChange={(preset) => onStyle(diffPinOverride(type, { preset: preset as PinPresetId }))}
      />
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Shape"
          value={style.shape}
          options={SHAPES}
          onChange={(shape) => change({ shape: shape as PinShape })}
        />
        <Field label="Colour">
          {(id) => (
            <ColorInput
              id={id}
              value={style.color}
              fallback={PIN_PRESETS[usual].color}
              onCommit={(color) => change({ color })}
            />
          )}
        </Field>
      </div>
      <SelectField
        label="Show its name"
        value={style.labelMode}
        options={LABELS}
        onChange={(labelMode) => change({ labelMode: labelMode as PinLabelMode })}
      />
      {style.labelMode === "auto" && (
        <>
          <NumberField
            label="Importance (0 to 10)"
            value={style.priority}
            onCommit={(priority) => priority !== undefined && change({ priority })}
          />
          <Hint>Where names crowd each other, the most important ones show first.</Hint>
        </>
      )}
      {own && (
        <Button variant="ghost" size="sm" onClick={() => onStyle(undefined)}>
          Use the usual look
        </Button>
      )}
    </Fold>
  );
}
