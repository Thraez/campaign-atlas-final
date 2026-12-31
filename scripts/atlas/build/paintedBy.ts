/**
 * The code that paints what `keptResults` keeps of the sea, as a hash: another way to paint is another
 * entry, and nobody has to remember a number. A stale picture could show what a fix took out.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OCEAN = "scripts/atlas/ocean";
/** What the painting runs with besides the ocean folder. `painted-by.test.ts` finds one that is missing. */
const BESIDE = [
  "scripts/atlas/build/blendMaps.ts",
  "scripts/atlas/build/smallMap.ts",
  "scripts/atlas/build/softMaps.ts",
  "scripts/atlas/redactFogMap.ts",
  "src/atlas/assets/imageEncoding.ts",
  "src/atlas/content/slugify.ts",
  "src/atlas/fog/effectiveLit.ts",
  "src/atlas/geometry/mapPlace.ts",
  "src/atlas/geometry/polygon.ts",
  "src/atlas/ocean/mapTree.ts",
];

export const paintingFiles = (root = HERE): string[] => [
  ...fs
    .readdirSync(path.join(root, OCEAN))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .sort()
    .map((f) => `${OCEAN}/${f}`),
  ...BESIDE,
];

/** `versions`: of `sharp` and the libraries in it, which make the files. */
export function paintedBy(root = HERE, versions: object = sharp.versions): string {
  const h = crypto.createHash("sha256").update(JSON.stringify(versions));
  for (const f of paintingFiles(root)) {
    const bytes = fs.readFileSync(path.join(root, f));
    h.update(`\0${f}\0${bytes.length}\0`).update(bytes);
  }
  return h.digest("hex");
}
