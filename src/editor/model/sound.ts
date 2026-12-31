/** Sound areas and the sound of the sea, as commands (`commands.ts`). A new one starts hidden from players. */
import type { EntityVisibility, Point, SoundBed } from "@/atlas/content/schema";
import type { MapV2, OceanSoundV2, SoundAreaV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import {
  allMaps,
  areaPoints,
  CommandError,
  needMap,
  numberedId,
  perCampaign,
  withMap,
  type Command,
} from "./commands";

export const newSoundId = (set: SourceSet) =>
  numberedId(
    "sound",
    new Set(allMaps(set).flatMap(({ map }) => (map.sound ?? []).map((s) => s.id))),
  );

/** What the editor calls a sound: its own name, else that of the area it follows, else its file. */
export const soundName = (map: Pick<MapV2, "regions">, s: SoundAreaV2): string =>
  s.name ||
  (s.regionId !== undefined && map.regions?.find((r) => r.id === s.regionId)?.name) ||
  s.bed.src.replace(/^.*\//, "");

/** Where it plays: its own shape, or that of the area it follows. */
export const soundPoints = (map: MapV2, s: SoundAreaV2): Point[] =>
  s.points ?? map.regions?.find((r) => r.id === s.regionId)?.points ?? [];

function withSound(
  set: SourceSet,
  mapId: string,
  id: string,
  change: (s: SoundAreaV2) => SoundAreaV2 | null,
): SourceSet {
  return withMap(set, mapId, (m) => {
    if (!m.sound?.some((s) => s.id === id)) throw new CommandError("That sound is gone.");
    return {
      ...m,
      sound: m.sound.flatMap((s) => {
        const next = s.id === id ? change(s) : s;
        return next ? [next] : [];
      }),
    };
  });
}

function needRegion(map: MapV2, regionId: string) {
  const region = map.regions?.find((r) => r.id === regionId);
  if (!region) throw new CommandError("That area is gone.");
  return region;
}

/** `where`: a drawn shape, or the id of an area whose shape and players it takes. */
export const addSound =
  (mapId: string, id: string, src: string, where: readonly Point[] | string): Command =>
  (set) => {
    if (!src) throw new CommandError("Choose a sound file first.");
    const sound: SoundAreaV2 =
      typeof where === "string"
        ? { id, regionId: needRegion(needMap(set, mapId).map, where).id, bed: { src } }
        : { id, points: areaPoints(where), visibility: "dm", bed: { src } };
    return withMap(set, mapId, (m) => ({ ...m, sound: [...(m.sound ?? []), sound] }));
  };

export interface SoundPatch {
  /** Empty: it goes by its area's name, or its file's. */
  name?: string;
  points?: Point[];
  bed?: Partial<SoundBed>;
}

export const updateSound =
  (mapId: string, id: string, { name, points, bed }: SoundPatch): Command =>
  (set) =>
    withSound(set, mapId, id, (s) => ({
      ...s,
      ...(name !== undefined && { name: name.trim() || undefined }),
      ...(points && { points: areaPoints(points) }),
      ...(bed && { bed: { ...s.bed, ...bed } }),
    }));

/** Keep a sound with a shape of its own from one campaign's players. */
export const hideSound =
  (mapId: string, id: string, campaign: string): Command =>
  (set) =>
    withSound(set, mapId, id, (s) => ({
      ...s,
      visibility: perCampaign(set, s.visibility, campaign, "dm"),
    }));

/**
 * Let it follow an area, or with null give it a shape of its own. That one
 * starts as the area's, for the DM only: its players came from the area.
 */
export const moveSound =
  (mapId: string, id: string, regionId: string | null): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    return withSound(set, mapId, id, (s) => {
      if ((s.regionId ?? null) === regionId) return s;
      const { regionId: _r, points: _p, visibility: _v, ...rest } = s;
      return regionId === null
        ? { ...rest, points: soundPoints(map, s), visibility: "dm" }
        : { ...rest, regionId: needRegion(map, regionId).id };
    });
  };

export const setSoundVisibility =
  (mapId: string, id: string, campaign: string, value: EntityVisibility): Command =>
  (set) =>
    withSound(set, mapId, id, (s) => {
      if (s.regionId !== undefined) throw new CommandError("It follows its area.");
      return { ...s, visibility: perCampaign(set, s.visibility, campaign, value) };
    });

export const deleteSound =
  (mapId: string, id: string): Command =>
  (set) =>
    withSound(set, mapId, id, () => null);

/** What plays where no map's own sound does; null for nothing. Who hears it stays as it was. */
export const setOceanSound =
  (sound: Pick<OceanSoundV2, "world" | "bed"> | null): Command =>
  (set) => {
    const { sound: old, ...ocean } = set.atlas.ocean;
    if (sound === null) return { ...set, atlas: { ...set.atlas, ocean } };
    if (!sound.bed.src) throw new CommandError("Choose a sound file first.");
    if (!set.worlds.has(sound.world)) throw new CommandError("That world is gone.");
    const next = { ...sound, visibility: old?.visibility ?? "dm" };
    return { ...set, atlas: { ...set.atlas, ocean: { ...ocean, sound: next } } };
  };

export const setOceanSoundVisibility =
  (campaign: string, value: EntityVisibility): Command =>
  (set) => {
    const { ocean } = set.atlas;
    if (!ocean.sound) throw new CommandError("That sound is gone.");
    const visibility = perCampaign(set, ocean.sound.visibility, campaign, value);
    const sound = { ...ocean.sound, visibility };
    return { ...set, atlas: { ...set.atlas, ocean: { ...ocean, sound } } };
  };
