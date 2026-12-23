/**
 * Who sees the selected thing, one line per campaign (ADR-0006, question 3):
 * what the DM set, and in plain words why its players still don't get it.
 */
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import type { EntityVisibility } from "@/atlas/content/schema";
import type { MapState, VisibilityValue } from "@/atlas/content/schemaV2";
import { isPlayerVisible } from "@/atlas/content/visibility";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { Group, SELECT } from "./fields";

const LEVELS: { value: EntityVisibility; label: string }[] = [
  { value: "player", label: "Players" },
  { value: "rumor", label: "Players, as a rumour" },
  { value: "dm", label: "DM only" },
];
const STATES: { value: MapState; label: string }[] = [
  { value: "unknown", label: "Not found yet" },
  { value: "open", label: "Found" },
  { value: "fogged", label: "Found, with fog" },
];

export function WhoSees({
  set,
  visibility,
  whyHidden,
  mapId,
  onVisibility,
  onMapState,
}: {
  set: SourceSet;
  visibility: VisibilityValue | undefined;
  /** For a campaign: why its players don't get this, or null when they do. */
  whyHidden: (campaign: string) => string | null;
  /** Set for a map, which a campaign also has to have found. */
  mapId?: string;
  onVisibility: (campaign: string, v: EntityVisibility) => void;
  onMapState?: (campaign: string, s: MapState) => void;
}) {
  return (
    <Group title="Who sees it">
      <ul className="space-y-3">
        {set.atlas.campaigns.map((id) => {
          const campaign = set.campaigns.get(id);
          const name = campaign?.name ?? id;
          const level = visibilityFor(visibility, id);
          const shown = isPlayerVisible(level);
          const state =
            mapId === undefined
              ? undefined
              : campaign && Object.hasOwn(campaign.maps, mapId)
                ? campaign.maps[mapId].state
                : "unknown";
          const why = shown ? whyHidden(id) : null;
          return (
            <li key={id} className="space-y-1">
              <div className="truncate font-medium">{name}</div>
              <div className="flex gap-2">
                <select
                  aria-label={`${name}: who sees it`}
                  className={SELECT}
                  value={level === "hidden" ? "dm" : level}
                  onChange={(e) => onVisibility(id, e.target.value as EntityVisibility)}
                >
                  {LEVELS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
                {state !== undefined && (
                  <select
                    aria-label={`${name}: found?`}
                    className={SELECT}
                    value={state}
                    onChange={(e) => onMapState?.(id, e.target.value as MapState)}
                  >
                    {/* Fog can't be drawn here yet, so it is only offered where it is on. */}
                    {STATES.filter(
                      (s) =>
                        s.value !== "fogged" ||
                        state === "fogged" ||
                        (campaign?.maps[mapId!]?.reveals?.length ?? 0) > 0,
                    ).map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {why && <p className="text-xs text-primary">Still hidden: {why}</p>}
            </li>
          );
        })}
      </ul>
    </Group>
  );
}
