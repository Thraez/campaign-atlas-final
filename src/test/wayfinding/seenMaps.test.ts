// @vitest-environment jsdom
/** R-115: which maps a player has seen: once each, per campaign, also where nothing can be stored. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setPlayerScope } from "@/lib/playerScope";
import { _newPageForTests, seenMaps } from "@/atlas/visited/seenMaps";

beforeEach(() => {
  localStorage.clear();
  _newPageForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  setPlayerScope(null);
});

it("remembers a map on the next visit, in its own campaign only", () => {
  setPlayerScope("sandbox");
  expect(seenMaps.has("isle")).toBe(false);
  seenMaps.add("isle");
  seenMaps.add("reef");
  _newPageForTests();
  expect(seenMaps.has("isle")).toBe(true);
  expect(seenMaps.has("reef")).toBe(true);
  expect(seenMaps.has("cove")).toBe(false);
  setPlayerScope("main");
  expect(seenMaps.has("isle")).toBe(false);
});

it("storage blocked: remembers for as long as the page", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  seenMaps.add("isle");
  expect(seenMaps.has("isle")).toBe(true);
  _newPageForTests();
  expect(seenMaps.has("isle")).toBe(false);
});

it("a spoiled list counts as empty and is written anew", () => {
  localStorage.setItem("atlas-maps-seen-v1", '{"isle":');
  expect(seenMaps.has("isle")).toBe(false);
  seenMaps.add("isle");
  _newPageForTests();
  expect(seenMaps.has("isle")).toBe(true);
});
