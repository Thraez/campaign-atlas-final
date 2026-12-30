/**
 * What a campaign would see on a map if it weren't under fog, by the build's
 * own reasons. The build names fog first, so what a hidden area takes with it
 * is left out here: clearing the fog would not show that.
 */
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { areaContents } from "./areas";
import { allMaps } from "./commands";
import { soundName } from "./sound";
import type { Verdicts } from "./verdicts";

export function underFog(
  set: SourceSet,
  map: MapV2,
  verdicts: Verdicts,
  pinName: (index: number, on: MapV2) => string,
): string[] {
  const { why } = verdicts;
  const maps = allMaps(set).map((m) => m.map);
  const gone = (map.regions ?? [])
    .filter((r) => verdicts.hides(map.id, r.id))
    .map((r) => areaContents(map, maps, r));
  const pins = map.pins ?? [];
  const fogged = (index: number) =>
    why("pin", map.id, index) === "fogged" && !gone.some((g) => g.pins.includes(index));
  /** Kept back only by fog on the pins it stops at, not by a pin hidden for good. */
  const stopsFogged = (notes: string[]) => {
    const kept = notes
      .map((note) => pins.findIndex((p) => p.note === note))
      .filter((i) => i < 0 || why("pin", map.id, i) !== null);
    return kept.length > 0 && kept.every((i) => i >= 0 && fogged(i));
  };
  const routes = (map.routes ?? []).filter((r) => {
    if (gone.some((g) => g.routes.includes(r.id))) return false;
    const reason = why("route", map.id, r.id);
    return (
      reason === "fogged" ||
      (reason === "waypoint-hidden" &&
        stopsFogged(r.waypoints.flatMap((w) => (Array.isArray(w) ? [] : [w.entityId]))))
    );
  });
  const whole = "shown once all of it is clear";
  /** The same for what sits on a map further in and lies over this one's fog (R-124). */
  const further = maps.flatMap((m) => {
    const over = (kind: "pin" | "route" | "region" | "sound", item: number | string) =>
      why(kind, m.id, item) === "ground-fogged" && verdicts.over(kind, m.id, item)?.map === map.id;
    const covered = gone.flatMap((g) => g.further.filter((f) => f.map === m.id));
    const on = `on ${m.name}`;
    return [
      ...(m.pins ?? []).flatMap((_, i) =>
        over("pin", i) && !covered.some((c) => c.pins.includes(i))
          ? [`${pinName(i, m)} (pin ${on})`]
          : [],
      ),
      ...(m.routes ?? []).flatMap((r) =>
        over("route", r.id) && !covered.some((c) => c.routes.includes(r.id))
          ? [`${r.name} (route ${on}, ${whole})`]
          : [],
      ),
      ...(m.regions ?? []).flatMap((r) =>
        over("region", r.id) && !covered.some((c) => c.regions.includes(r.id))
          ? [`${r.name} (area ${on}, ${whole})`]
          : [],
      ),
      ...(m.sound ?? []).flatMap((s) =>
        over("sound", s.id) && !covered.some((c) => c.sounds.includes(s.id))
          ? [`${soundName(m, s)} (sound ${on}, ${whole})`]
          : [],
      ),
    ];
  });
  return [
    ...pins.flatMap((_, i) => (fogged(i) ? [pinName(i, map)] : [])),
    ...maps.flatMap((m) =>
      ((m.parent === map.id && why("map", m.id) === "frame-fogged") ||
        (why("map", m.id) === "ground-fogged" && verdicts.over("map", m.id)?.map === map.id)) &&
      !gone.some((g) => g.maps.includes(m.id))
        ? [`${m.name} (map, ${whole})`]
        : [],
    ),
    ...routes.map((r) => `${r.name} (route, ${whole})`),
    ...(map.regions ?? []).flatMap((r) =>
      why("region", map.id, r.id) === "fogged" && !gone.some((g) => g.regions.includes(r.id))
        ? [`${r.name} (area, ${whole})`]
        : [],
    ),
    ...(map.sound ?? []).flatMap((s) =>
      why("sound", map.id, s.id) === "fogged" && !gone.some((g) => g.sounds.includes(s.id))
        ? [`${soundName(map, s)} (sound, ${whole})`]
        : [],
    ),
    ...further,
  ];
}
