/**
 * The towns of a copy of the test world, with their edge as it was drawn. Since R-125 two of them
 * fade into the land round them, so their picture is made anew at the build: a test that looks for
 * a source picture's own bytes in what ships would find nothing, shown or hidden.
 */
import fs from "node:fs";
import path from "node:path";

const FADES = ", blend: { into: land }";

export function squareTowns(root: string): void {
  const file = path.join(root, "content-next/quessaly/_atlas/world.yaml");
  const parts = fs.readFileSync(file, "utf8").split(FADES);
  if (parts.length !== 3) throw new Error(`expected two maps with "${FADES}" in ${file}`);
  fs.writeFileSync(file, parts.join(""));
}
