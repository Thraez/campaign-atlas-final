// @vitest-environment node
/**
 * R-91: two searches became look-ups. Each must find what the plain search
 * found, the first one included: the pins that must not ship (the campaign
 * scan) and the line a warning points at (the publish check).
 */
import { describe, expect, it } from "vitest";
import { PIN_EPSILON, pinLocationFindings } from "../../../scripts/check-campaign-isolation";
import { lineOfId } from "../../../scripts/atlas/editor-publish/content";
import type { PinLocation } from "../../atlas/content/resolveCampaign";

/** The same numbers in every run. */
function dice(seed: number) {
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)];
}

describe("the pins that must not ship", () => {
  const norm = (s: string) => s.normalize("NFC").toLowerCase();
  type Placement = Record<string, unknown>;

  /** The search as it was: every hidden pin, for every placement. */
  const plain = (placements: Placement[], pins: PinLocation[]) =>
    placements.flatMap((p, i) => {
      const hit = pins.find(
        (l) =>
          p.mapId === l.map &&
          (typeof l.note !== "string" ||
            (typeof p.entityId === "string" && norm(p.entityId) === norm(l.note))) &&
          typeof p.x === "number" &&
          typeof p.y === "number" &&
          Math.abs(p.x - l.x) <= PIN_EPSILON &&
          Math.abs(p.y - l.y) <= PIN_EPSILON,
      );
      return hit
        ? [
            `placements[${i}]: note "${hit.note}" at the location of a pin that doesn't ship (map "${hit.map}", ${hit.x}, ${hit.y})`,
          ]
        : [];
    });

  it("finds the same as the plain search, on lists with odd and broken entries", () => {
    const pick = dice(91);
    // Two ways to write one name, and entries no build makes.
    const notes = ["old-mill", "Old-Mill", "caf\u00e9", "cafe\u0301", "inn", undefined, 7];
    const maps = ["osk", "OSK", "town", undefined, null];
    const at = [10, 10 + PIN_EPSILON / 2, 10 - PIN_EPSILON * 2, 20, "10", undefined, NaN];
    let found = 0;
    for (let round = 0; round < 300; round++) {
      const pins = Array.from({ length: 12 }, (_, index) => ({
        map: pick(maps),
        note: pick(notes),
        index,
        x: pick(at),
        y: pick(at),
      })) as unknown as PinLocation[];
      const placements = Array.from({ length: 25 }, () => ({
        mapId: pick(maps),
        entityId: pick(notes),
        x: pick(at),
        y: pick(at),
      }));
      const want = plain(placements, pins);
      expect(pinLocationFindings({ placements }, pins)).toEqual(want);
      found += want.length;
    }
    expect(found).toBeGreaterThan(100);
  });
});

describe("the line of an id", () => {
  const plain = (lines: string[], id: string, from = 0) => {
    const re = new RegExp(
      `\\b(?:id|note|map):\\s*["']?${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']?\\s*(?:[,}#]|$)`,
    );
    const at = lines.findIndex((l, i) => i >= from && re.test(l));
    return at < 0 ? undefined : at + 1;
  };

  it("is the same as by reading down the file", () => {
    const pick = dice(92);
    const ids = ["mill", "mill-2", "old-mill", "mill 2", "caf\u00e9", "2", "id", "a.b", "", "note"];
    const keys = ["id", "note", "map", "grid", "opensMap", "- id", "{ id", "- { note", "name"];
    const quotes = ["", "", '"', "'"];
    const ends = ["", ",", " }", " # here", " x", "\r", ", y: 3 }", ":"];
    let found = 0;
    for (let round = 0; round < 300; round++) {
      const part = () =>
        `${pick(keys)}:${pick(["", " ", "  "])}${pick(quotes)}${pick(ids)}${pick(quotes)}${pick(ends)}`;
      const lines = Array.from({ length: 15 }, () => pick(["", " "]) + part() + pick(["", part()]));
      for (const id of ids) {
        for (const from of [0, 6, 20]) {
          const want = plain(lines, id, from);
          expect(lineOfId(lines, id, from), `${id} from ${from} in\n${lines.join("\n")}`).toBe(
            want,
          );
          if (want) found++;
        }
      }
    }
    expect(found).toBeGreaterThan(1000);
  });
});
