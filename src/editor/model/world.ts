/** Changes to a world's own settings and to the ocean, as commands (`commands.ts`). */
import { boxOf, placementCorners } from "@/atlas/canvas/canvasGeometry";
import type {
  AssetCredit,
  CreditsConfig,
  WaterConfig,
  WorldCalendar,
} from "@/atlas/content/schema";
import type { VaultFolders } from "@/atlas/import/vaultFolders";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { listWords } from "../history/words";
import { CommandError, findMap, withWorld, type Command } from "./commands";

export const renameWorld =
  (world: string, name: string): Command =>
  (set) => {
    if (!name.trim()) throw new CommandError("Give the world a name.");
    return withWorld(set, world, (w) => ({ ...w, world: { ...w.world, name: name.trim() } }));
  };

/** Why a world can't be deleted, or null: only an empty one can. */
export function worldInUse(
  set: SourceSet,
  notes: readonly { world: string }[],
  world: string,
): string | null {
  const maps = set.worlds.get(world)?.maps.length ?? 0;
  const own = notes.filter((n) => n.world === world).length;
  const has = [
    ...(maps > 0 ? [maps === 1 ? "1 map" : `${maps} maps`] : []),
    ...(own > 0 ? [own === 1 ? "1 note" : `${own} notes`] : []),
    ...(set.atlas.ocean.sound?.world === world ? ["the sound of the sea"] : []),
  ];
  return has.length > 0 ? `It still has ${listWords(has)}.` : null;
}

/** Take an empty world out of the atlas. Pictures and keys in its folder stay on disk. */
export const deleteWorld =
  (world: string, notes: readonly { world: string }[]): Command =>
  (set) => {
    if (!set.worlds.has(world)) throw new CommandError("That world is gone.");
    const inUse = worldInUse(set, notes, world);
    if (inUse) throw new CommandError(`${inUse} Delete those first.`);
    const worlds = new Map(set.worlds);
    worlds.delete(world);
    return {
      ...set,
      atlas: { ...set.atlas, worlds: set.atlas.worlds.filter((id) => id !== world) },
      worlds,
    };
  };

/** A calendar with nothing in it is no calendar. */
export const setCalendar =
  (world: string, calendar: WorldCalendar): Command =>
  (set) => {
    const { months } = calendar;
    if (months.some((m) => !m.name.trim())) throw new CommandError("Every month needs a name.");
    if (months.some((m) => !(m.days > 0 && Number.isInteger(m.days)))) {
      throw new CommandError("A month needs a whole number of days, 1 or more.");
    }
    const name = calendar.name?.trim() || undefined;
    const epochName = calendar.epochName?.trim() || undefined;
    const empty = months.length === 0 && !name && !epochName;
    return withWorld(set, world, (w) => ({
      ...w,
      calendar: empty ? undefined : { ...calendar, name, epochName },
    }));
  };

export const setWater =
  (world: string, patch: WaterConfig): Command =>
  (set) =>
    withWorld(set, world, (w) => ({ ...w, water: { ...w.water, ...patch } }));

/** Who gets the notes of each vault folder, in Sync. */
export const setVaultFolders =
  (world: string, vaultFolders: VaultFolders): Command =>
  (set) =>
    withWorld(set, world, (w) => ({ ...w, vaultFolders }));

export const setCredits =
  (world: string, patch: CreditsConfig): Command =>
  (set) =>
    withWorld(set, world, (w) => ({ ...w, credits: { ...w.credits, ...patch } }));

/** Credit one image. An empty text takes the credit away. */
export const setAssetCredit =
  (world: string, src: string, patch: Partial<AssetCredit>): Command =>
  (set) =>
    withWorld(set, world, (w) => {
      const { [src]: old, ...rest } = w.assetCredits ?? {};
      const next: AssetCredit = { ...(old ?? { credit: "", enabled: true }), ...patch };
      const credit = next.credit.trim();
      const all = credit ? { ...w.assetCredits, [src]: { ...next, credit } } : rest;
      return { ...w, assetCredits: Object.keys(all).length > 0 ? all : undefined };
    });

/** Resize the ocean. Its top left corner stays, and so do the maps on it. */
export const resizeOcean =
  (width: number, height: number): Command =>
  (set) => {
    if (!(width > 0 && height > 0)) throw new CommandError("The ocean needs a size.");
    const old = set.atlas.ocean;
    const cut = set.atlas.onOcean.flatMap((p) => {
      const map = findMap(set, p.map)?.map;
      const box = map && boxOf(placementCorners(p, map));
      // A map that already hangs over the edge is as the DM left it.
      const fits = (w: number, h: number) => !!box && box.maxX <= w && box.maxY <= h;
      return map && fits(old.width, old.height) && !fits(width, height) ? [map.name] : [];
    });
    if (cut.length > 0) {
      throw new CommandError(`That would cut off ${cut.join(", ")}. Move it first.`);
    }
    return {
      ...set,
      atlas: {
        ...set.atlas,
        ocean: { ...old, width: Math.round(width), height: Math.round(height) },
      },
    };
  };
