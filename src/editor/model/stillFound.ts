/**
 * Notes players can still read by search or a link though their pins are out of
 * sight (ADR-0004 rules 6 and 9: hiding a place never hides its note).
 */
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { allMaps } from "./commands";
import type { Verdicts } from "./verdicts";

/**
 * The ids of the notes of these pins that one of these campaigns still gets,
 * while none of the note's other pins is seen there.
 */
export function stillFound(
  set: SourceSet,
  mapId: string,
  pins: readonly number[],
  verdicts: readonly Verdicts[],
): string[] {
  const maps = allMaps(set).map(({ map }) => map);
  const mine = maps.find((m) => m.id === mapId)?.pins ?? [];
  const ids = [...new Set(pins.map((i) => mine[i].note))];
  return ids.filter((id) =>
    verdicts.some(
      (v) =>
        v.note(id) === null &&
        !maps.some((m) =>
          m.pins?.some(
            (p, i) =>
              p.note === id && !(m.id === mapId && pins.includes(i)) && v.pin(m.id, i) === null,
          ),
        ),
    ),
  );
}
