import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { dealShards, overTime, secondsOf, SLOW_FILES } from "./testWeights";

const slow = Object.keys(SLOW_FILES);
const quick = Array.from({ length: 400 }, (_, i) => `src/test/q${i}.test.ts${i % 2 ? "x" : ""}`);

describe("the shards", () => {
  it("hold every file once, whatever order they come in", () => {
    const files = [...quick, ...slow];
    const shards = dealShards(files, 4);
    expect(shards.flat().sort()).toEqual([...files].sort());
    expect(dealShards([...files].reverse(), 4)).toEqual(shards);
  });

  it("take about the same time each, and share the slow files", () => {
    const shards = dealShards([...slow, ...quick], 4);
    const seconds = shards.map((s) => s.reduce((n, f) => n + secondsOf(f), 0));
    expect(Math.max(...seconds) - Math.min(...seconds)).toBeLessThan(5);
    for (const s of shards) expect(s.filter((f) => slow.includes(f)).length).toBeGreaterThan(1);
  });

  it("still get every file when there are fewer than shards", () => {
    expect(dealShards(["b.test.ts", "a.test.ts"], 4)).toEqual([
      ["a.test.ts"],
      ["b.test.ts"],
      [],
      [],
    ]);
  });

  it("know slow files that exist", () => {
    expect(slow.filter((f) => !fs.existsSync(f))).toEqual([]);
  });
});

describe("the files over their time", () => {
  it("are named from the run's output, in colour or not, and others not", () => {
    const preview = "src/test/editor/editor-preview.test.ts";
    const output = [
      "\u001b[32m ✓\u001b[39m  node  src/test/a.test.ts (3 tests) 31234ms",
      " ✓  dom  src/test/b.test.tsx (3 tests | 1 skipped) 29000ms",
      " ❯  node  src/test/c.test.ts (1 test | 1 failed) 40000ms",
      ` ✓  node  ${preview} (6 tests) 61000ms`,
      "   ✓ a single test 50000ms",
    ].join("\n");
    expect(overTime(output)).toEqual([
      "src/test/a.test.ts: 31 s, over 30 s",
      "src/test/c.test.ts: 40 s, over 30 s",
    ]);
    expect(overTime(` ✓  node  ${preview} (6 tests) 91000ms`)).toEqual([
      `${preview}: 91 s, over 90 s`,
    ]);
  });
});
