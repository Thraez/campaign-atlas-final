/**
 * eval-46: one rule for "a player-visible region or route leaks the entity it
 * names", for the build of either schema.
 */
import { describe, it, expect } from "vitest";
import { linkLeaksToPlayers } from "@/atlas/content/visibility";
import type { EntityVisibility } from "@/atlas/content/schema";

describe("linkLeaksToPlayers", () => {
  const cases: [EntityVisibility, EntityVisibility | undefined, boolean][] = [
    ["player", "player", false],
    ["player", "rumor", false],
    ["player", "dm", true],
    ["player", "hidden", true],
    ["player", undefined, true],
    ["rumor", "player", false],
    ["rumor", "dm", true],
    ["rumor", "hidden", true],
    ["rumor", undefined, true],
    ["dm", "dm", false],
    ["dm", undefined, false],
    ["hidden", "dm", false],
  ];
  it.each(cases)("%s item -> %s entity leaks: %s", (item, target, leaks) => {
    expect(linkLeaksToPlayers(item, target)).toBe(leaks);
  });
});
