import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { revealedFindings, revealedIds } from "./revealed";

const atlas = (...ids: string[]) => ({ entities: ids.map((id) => ({ id, body: `${id} body` })) });

describe("revealedIds", () => {
  it("lists the current ids the baseline lacks, sorted", () => {
    expect(revealedIds(atlas("c", "a", "b"), atlas("b"))).toEqual(["a", "c"]);
  });

  it("never lists a baseline id that is hidden now", () => {
    expect(revealedIds(atlas("a"), atlas("a", "hidden-since"))).toEqual([]);
  });

  it("is empty with no baseline (first publish)", () => {
    expect(revealedIds(atlas("a", "b"), null)).toEqual([]);
  });
});

describe("revealedFindings", () => {
  it("accepts { ids } whose every id is a note of atlas.json", () => {
    expect(revealedFindings({ ids: ["a"] }, atlas("a", "b"))).toEqual([]);
    expect(revealedFindings({ ids: [] }, atlas())).toEqual([]);
  });

  it("refuses an id that is not in the player atlas", () => {
    expect(revealedFindings({ ids: ["a", "dm-only"] }, atlas("a"))).toEqual([
      'revealed.json: "dm-only" is not a note of atlas.json',
    ]);
  });

  it("refuses any other shape, including a whole atlas", () => {
    for (const bad of [
      null,
      [],
      { ids: "a" },
      { ids: [1] },
      { ids: ["a"], extra: 1 },
      atlas("a"),
    ]) {
      expect(revealedFindings(bad, atlas("a")).length).toBeGreaterThan(0);
    }
  });
});
