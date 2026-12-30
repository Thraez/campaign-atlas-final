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
import { pinPriority, RANK_PRIORITY, rankOf, type Rank } from "@/atlas/pins/rank";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import { Button } from "@/components/ui/button";
import { typeName } from "../model/typeName";
import { ColorInput, Field, Fold, Hint, SelectField } from "./fields";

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

const RANK_NAMES: Record<Rank, string> = { big: "Early", medium: "Medium", small: "Late" };

export function PinLook({
  pin,
  type,
  leadsToMap = false,
  onStyle,
}: {
  pin: PinV2;
  /** The note's kind. */
  type: string | undefined;
  /** It opens a map, or its note is a map's own: then it is a size larger by itself. */
  leadsToMap?: boolean;
  /** undefined: back to what the kind gives. */
  onStyle: (style: PinOverride | undefined) => boolean;
}) {
  const own = pin.pin as PinOverride | undefined;
  const style = resolvePinStyle(type, own);
  const usual = defaultPresetForType(type);
  const change = (patch: PinOverride) => {
    const { priority, ...rest } = { ...own, preset: own?.preset ?? usual, ...patch };
    const differs = diffPinOverride(type, rest);
    // A size the DM picked is kept also where it is the kind's own: automatic can change.
    onStyle(priority === undefined ? differs : { ...differs, priority });
  };
  const automatic = rankOf(pinPriority(type, { preset: own?.preset }, leadsToMap));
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
      <SelectField
        label="How early it shows"
        value={own?.priority === undefined ? "auto" : rankOf(own.priority)}
        options={[
          { value: "auto", label: `Automatic (${RANK_NAMES[automatic]})` },
          ...Object.entries(RANK_NAMES).map(([value, label]) => ({ value, label })),
        ]}
        onChange={(rank) =>
          change({ priority: rank === "auto" ? undefined : RANK_PRIORITY[rank as Rank] })
        }
      />
      <Hint>
        An early pin shows from further out, and where names crowd each other its name comes first.
        The pin itself stays the same size.
      </Hint>
      {own && (
        <Button variant="ghost" size="sm" onClick={() => onStyle(undefined)}>
          Use the usual look
        </Button>
      )}
    </Fold>
  );
}
