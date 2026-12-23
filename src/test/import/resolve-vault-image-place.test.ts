/** Two pictures with one name: a note gets the one beside it, as Obsidian shows it. */
import { expect, it } from "vitest";
import { resolveVaultImage } from "@/atlas/import/resolveVaultImage";

const INDEX = ["01_Lore/A/map.png", "01_Lore/B/A/map.png", "01_Lore/B/map.png", "A/map.png"];

it.each([
  ["map.png", "01_Lore/B/map.png"],
  ["A/map.png", "01_Lore/B/A/map.png"],
])("%s", (src, relPath) => {
  const found = resolveVaultImage(src, "01_Lore/B/Note.md", ["A/map.png", ...INDEX], []);
  expect(found).toEqual({ ok: true, relPath });
});
