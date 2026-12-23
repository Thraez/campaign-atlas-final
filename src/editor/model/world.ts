/** Changes to a world's own settings and to the ocean, as commands (`commands.ts`). */
import { boxOf, placementCorners } from "@/atlas/canvas/canvasGeometry";
import type {
  AssetCredit,
  CreditsConfig,
  WaterConfig,
  WorldCalendar,
} from "@/atlas/content/schema";
import { CommandError, findMap, withWorld, type Command } from "./commands";

export const renameWorld =
  (world: string, name: string): Command =>
  (set) => {
    if (!name.trim()) throw new CommandError("Give the world a name.");
    return withWorld(set, world, (w) => ({ ...w, world: { ...w.world, name: name.trim() } }));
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
