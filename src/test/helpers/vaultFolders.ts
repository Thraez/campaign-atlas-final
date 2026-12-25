/** Who gets the notes of each folder of an invented vault, as the Sync panel saves it (R-118). */
import fs from "node:fs";
import path from "node:path";

/** What the panel starts with for the folders the tests use. */
export const USUAL_FOLDERS = {
  "01_Lore": "players",
  "02_Regions": "players",
  "03_Entities": "dm",
  "04_Factions": "dm",
};

/** Writes the choices into a world's file. `undefined`: nobody chose yet. */
export function chooseFolders(
  contentRoot: string,
  choices: unknown = USUAL_FOLDERS,
  world = "quessaly",
): void {
  const file = path.join(contentRoot, world, "_atlas", "world.yaml");
  const text = fs.readFileSync(file, "utf8").replace(/^vaultFolders:.*\n/m, "");
  const next = text.replace(/^maps:/m, () => `vaultFolders: ${JSON.stringify(choices)}\nmaps:`);
  fs.writeFileSync(file, next);
}

/** As before the first choice. */
export function forgetFolders(contentRoot: string, world = "quessaly"): void {
  const file = path.join(contentRoot, world, "_atlas", "world.yaml");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/^vaultFolders:.*\n/m, ""));
}
