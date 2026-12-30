/** The map a pin opens, if any, and which players don't get that map (R-83). A new one starts here too (R-125). */
import { ImagePlus } from "lucide-react";
import type { MapV2, PinV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { Button } from "@/components/ui/button";
import { allMaps } from "../model/commands";
import type { Verdicts } from "../model/verdicts";
import { listWords } from "../history/words";
import { Hint, SelectField } from "./fields";

export function PinOpensMap({
  set,
  map,
  index,
  pin,
  verdictsFor,
  onChange,
  onOpen,
  onAdd,
}: {
  set: SourceSet;
  map: MapV2;
  index: number;
  pin: PinV2;
  verdictsFor: (campaign: string) => Verdicts;
  /** undefined: it opens no map. */
  onChange: (mapId: string | undefined) => void;
  onOpen: (mapId: string) => void;
  /** Add a map of the place the pin marks. */
  onAdd: () => void;
}) {
  const others = allMaps(set).filter((m) => m.map.id !== map.id);
  const add = (
    <Button variant="secondary" size="sm" className="w-full" onClick={onAdd}>
      <ImagePlus /> Add a map of this place…
    </Button>
  );
  if (others.length === 0) return add;
  const worlds = new Set(others.map((m) => m.world));
  const target = others.find((m) => m.map.id === pin.opensMap)?.map;
  const plainFor = target
    ? [...set.campaigns.values()].filter((c) => {
        const v = verdictsFor(c.id);
        return !v.pin(map.id, index) && v.map(target.id);
      })
    : [];
  return (
    <div className="space-y-2">
      <SelectField
        label="Opens a map"
        value={target?.id ?? ""}
        onChange={(id) => onChange(id || undefined)}
        options={[
          { value: "", label: "No map" },
          ...others.map(({ map: m, world }) => ({
            value: m.id,
            label:
              worlds.size > 1
                ? `${m.name} (${set.worlds.get(world)?.world.name ?? world})`
                : m.name,
          })),
        ]}
      />
      {!target && add}
      {target && (
        <>
          <Hint>
            A click on the pin takes players to {target.name}, and the pin&apos;s note opens beside
            it.
          </Hint>
          {plainFor.length > 0 && (
            <Hint>
              {listWords(plainFor.map((c) => c.name))} {plainFor.length === 1 ? "doesn't" : "don't"}{" "}
              get {target.name} yet. There it is a plain pin, and nothing says it opens a map.
            </Hint>
          )}
          <Button variant="secondary" size="sm" onClick={() => onOpen(target.id)}>
            Go to {target.name}
          </Button>
        </>
      )}
    </div>
  );
}
