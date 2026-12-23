/**
 * What uses a world's pictures, and changes to all their credits at once.
 *
 * The dev server asks `pictureUses` too before it deletes one, so nothing here
 * imports through `@/` but types.
 */
import type { NoteEntry } from "@/atlas/content/noteSource";
import type { AssetCredit } from "@/atlas/content/schema";
import type { WorldFileV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";

export interface PictureUse {
  kind: "note" | "map";
  id: string;
  /** Its title or name. */
  name: string;
  /** The note's file; none when the world's file sets a picture for a note that isn't there. */
  path?: string;
  /** Only in the hidden text of one of its secrets. */
  inSecret?: true;
}

/** Windows has one file for `A.png` and `a.png`, so a use of either counts for both. */
const keyOf = (src: string) => src.toLowerCase();

/** What uses each picture of a world. Ask it with the picture's path, `images/x.png`. */
export function pictureUses(
  world: WorldFileV2 | undefined,
  notes: readonly NoteEntry[],
): (src: string) => PictureUse[] {
  const uses = new Map<string, PictureUse[]>();
  const add = (src: string, use: PictureUse) => {
    const list = uses.get(keyOf(src)) ?? [];
    uses.set(keyOf(src), list);
    if (!list.some((u) => u.kind === use.kind && u.id === use.id)) list.push(use);
  };
  if (world) {
    for (const m of world.maps) {
      const use: PictureUse = { kind: "map", id: m.id, name: m.name };
      for (const l of m.layers) for (const src of [l.src, l.tileSrc]) if (src) add(src, use);
    }
    const here = notes.filter((n) => n.world === world.world.id);
    const noteUse = (n: NoteEntry): PictureUse => ({
      kind: "note",
      id: n.id,
      name: n.title,
      path: n.path,
    });
    for (const n of here) for (const src of n.pictures) add(src, noteUse(n));
    for (const [id, entry] of Object.entries(world.notes ?? {})) {
      if (!entry.picture) continue;
      const n = here.find((x) => x.id === id);
      add(entry.picture, n ? noteUse(n) : { kind: "note", id, name: id });
    }
    // Last, so a note that shows the picture too isn't said to hide it.
    for (const n of here) {
      for (const src of n.secretPictures ?? []) add(src, { ...noteUse(n), inSecret: true });
    }
  }
  return (src) => uses.get(keyOf(src)) ?? [];
}

/** Show the credit on every picture that has one, or on none. */
export const showAllCredits =
  (world: string, enabled: boolean) =>
  (set: SourceSet): SourceSet => {
    const file = set.worlds.get(world);
    const credits = Object.entries(file?.assetCredits ?? {});
    if (!file || credits.every(([, c]) => c.enabled === enabled)) return set;
    const assetCredits: Record<string, AssetCredit> = Object.fromEntries(
      credits.map(([src, c]) => [src, c.enabled === enabled ? c : { ...c, enabled }]),
    );
    return { ...set, worlds: new Map(set.worlds).set(world, { ...file, assetCredits }) };
  };
