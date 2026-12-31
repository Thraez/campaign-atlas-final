/** One tick for one map inside another and one campaign: ticked, its players get the map. */
import { useEffect, useId, useRef } from "react";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { mapSetting } from "../model/showMap";
import type { Verdicts } from "../model/verdicts";
import { campaignName } from "./noteUi";

export interface TickProps {
  set: SourceSet;
  verdictsFor: (campaign: string) => Verdicts;
  /** What would still hide each map from a campaign once it is ticked. */
  whatHides: (campaign: string, mapIds: readonly string[]) => ReadonlyMap<string, string | null>;
  onTick: (campaign: string, mapId: string, on: boolean) => void;
}

export function MapTick({
  set,
  verdictsFor,
  whatHides,
  onTick,
  map,
  campaign,
  beside,
}: TickProps & {
  map: MapV2;
  campaign: string;
  /** The maps ticked in the same list: they are judged together. */
  beside: readonly string[];
}) {
  const id = useId();
  const { on, fogged, rumor } = mapSetting(set, campaign, map.id);
  const gets = on && verdictsFor(campaign).map(map.id) === null;
  const why = gets ? null : (whatHides(campaign, beside).get(map.id) ?? null);
  const as = [...(rumor ? ["as a rumour"] : []), ...(fogged ? ["with fog"] : [])];
  const said = why
    ? on
      ? `Set to be seen, but still hidden. ${why} Players get it once that is gone. Clear the box to keep it hidden.`
      : `Can't be shown yet. ${why}`
    : gets && as.length > 0
      ? `They see it ${as.join(", ")}.`
      : null;
  // Neither shown nor off: the browser has no attribute for it, and a click clears it.
  const box = useRef<HTMLInputElement>(null);
  const waits = on && why !== null;
  useEffect(() => {
    if (box.current) box.current.indeterminate = waits;
  });
  const blocked = !on && why !== null;
  return (
    <div className="space-y-1">
      <label className="flex items-start gap-2 text-sm">
        <input
          ref={box}
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 accent-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          checked={gets}
          // Not `disabled`: the keyboard has to get here to hear why.
          aria-disabled={blocked || undefined}
          aria-describedby={said ? id : undefined}
          onChange={(e) => !blocked && onTick(campaign, map.id, !waits && e.target.checked)}
        />
        <span className="min-w-0 break-words">
          {set.atlas.campaigns.length > 1
            ? `${campaignName(set, campaign)} sees ${map.name}`
            : `Players see ${map.name}`}
        </span>
      </label>
      {said && (
        <p id={id} className={`pl-6 text-xs ${why ? "text-primary" : "text-muted-foreground"}`}>
          {said}
        </p>
      )}
    </div>
  );
}
