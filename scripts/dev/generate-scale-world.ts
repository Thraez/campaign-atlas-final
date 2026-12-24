/**
 * Writes a big invented v2 atlas into an empty folder outside the repo, to
 * measure with (R-68, R-84). See `scaleWorld.ts`, which also has the numbers
 * used when an option is left out: a long campaign as one DM keeps it.
 *
 *   npx tsx scripts/dev/generate-scale-world.ts --out <folder> [--worlds n]
 *     [--maps n] [--notes n] [--pins n] [--crowded n] [--routes n] [--areas n]
 *     [--campaigns n] [--secrets n] [--pictures n] [--bigMaps n]
 *
 * R-68's far bigger one: `--worlds 10 --maps 200 --notes 5000 --pins 5000
 * --crowded 600 --routes 800 --areas 1000 --campaigns 6 --secrets 0
 * --pictures 0 --bigMaps 0`.
 *
 * The folder gets `atlas.next.config.json`, `content-next/` and, once built,
 * the campaign stores (`stores/`); build it with
 * `npx tsx scripts/build-atlas.ts --player --strict --config <folder>/atlas.next.config.json`.
 */
import { parseArgs } from "node:util";
import { LIFELIKE, writeScaleWorld, type ScaleOptions } from "./scaleWorld";

const names = Object.keys(LIFELIKE) as (keyof ScaleOptions)[];
const { values } = parseArgs({
  options: Object.fromEntries(["out", ...names].map((n) => [n, { type: "string" as const }])),
});
const out = values.out;
if (typeof out !== "string") throw new Error("--out <folder> is needed");
const options = { ...LIFELIKE };
for (const n of names) {
  if (values[n] === undefined) continue;
  options[n] = Number(values[n]);
  if (!Number.isInteger(options[n]) || options[n] < 0) throw new Error(`--${n} is not a number`);
}
await writeScaleWorld(out, options);
console.log(
  `${out}: ${options.worlds + options.maps} maps, ${options.notes} notes, ${options.campaigns} campaigns`,
);
