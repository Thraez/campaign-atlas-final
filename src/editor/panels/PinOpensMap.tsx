/** The map a pin opens, if any, and which players don't get that map (R-83). A new one starts here too (R-125). */
import { useMemo } from "react";
import { Eye, ImagePlus } from "lucide-react";
import type { MapV2, PinV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { Button } from "@/components/ui/button";
import { allMaps } from "../model/commands";
import type { MapPlan } from "../model/showMap";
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
  planMap,
  onShowMap,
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
  /** What showing a map to a campaign would do, or why it can't. */
  planMap: (campaign: string, mapId: string) => MapPlan | { why: string };
  /** Ask to show the map to a campaign that has the pin. */
  onShowMap: (campaign: string, mapId: string) => void;
}) {
  const others = allMaps(set).filter((m) => m.map.id !== map.id);
  const worlds = new Set(others.map((m) => m.world));
  const target = others.find((m) => m.map.id === pin.opensMap)?.map;
  const plainFor = target
    ? [...set.campaigns.values()].filter((c) => {
        const v = verdictsFor(c.id);
        return !v.pin(map.id, index) && v.map(target.id);
      })
    : [];
  const targetId = target?.id;
  const plain = plainFor.map((c) => c.id).join(" ");
  // Worked out once for each state of the atlas: it judges all of it.
  const plans = useMemo(
    () =>
      new Map(
        targetId === undefined || !plain
          ? []
          : plain.split(" ").map((c) => [c, planMap(c, targetId)] as const),
      ),
    [planMap, plain, targetId],
  );
  const add = (
    <Button variant="secondary" size="sm" className="w-full" onClick={onAdd}>
      <ImagePlus /> Add a map of this place…
    </Button>
  );
  if (others.length === 0) return add;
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
          {plainFor.map((c) => {
            const plan = plans.get(c.id)!;
            return "why" in plan ? (
              <Hint key={c.id}>
                {c.name} can&apos;t get it yet. {plan.why}
              </Hint>
            ) : (
              <Button
                key={c.id}
                variant="secondary"
                size="sm"
                className="w-full"
                title="You see first what players will get"
                onClick={() => onShowMap(c.id, target.id)}
              >
                <Eye />{" "}
                <span className="truncate">
                  Show {target.name} to {c.name} too…
                </span>
              </Button>
            );
          })}
          <Button variant="secondary" size="sm" onClick={() => onOpen(target.id)}>
            Go to {target.name}
          </Button>
        </>
      )}
    </div>
  );
}
