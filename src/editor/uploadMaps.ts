/** Add map: upload the pictures, then add every map in one step (ADR-0006, E3; R-71 for many). */
import type { MapScale, Point } from "@/atlas/content/schema";
import type { PinV2 } from "@/atlas/content/schemaV2";
import type { UploadedImage } from "./api";
import { addMapAtPin, addMaps, newMapIds } from "./model/addMaps";
import { grewTooBig } from "./model/bigPicture";
import { findMap, newWorldId, type NewMap } from "./model/commands";
import type { EditorStore } from "./store";

export interface AddMapsRequest {
  maps: { file: File; name: string }[];
  /** The scale of a map this many pixels wide. */
  scaleFor: (imageWidth: number) => MapScale;
  where:
    /** `pin`: one map, of the place that pin of the parent marks. */
    | { kind: "inside"; parent: string; pin?: PinV2 }
    | { kind: "ocean"; world: { id: string } | { newName: string } };
}

const GONE = "The atlas isn't loaded.";

/** All of them or none. `grown`: what to say of files that got too big. `at`: where on the ocean, or on the map they go in. */
export async function uploadMaps(
  store: EditorStore,
  { maps, scaleFor, where }: AddMapsRequest,
  at: Point | undefined,
): Promise<{ problem: string } | { ids: string[]; grown: string[] }> {
  const before = store.getState();
  if (before.status !== "ready") return { problem: GONE };
  const world =
    where.kind === "inside"
      ? findMap(before.set, where.parent)?.world
      : "id" in where.world
        ? where.world.id
        : newWorldId(before.set, before.folders, where.world.newName);
  if (!world) return { problem: "That map is gone." };

  const images: UploadedImage[] = [];
  const fail = async (problem: string) => {
    for (const image of images) await store.discard(image);
    return { problem };
  };
  for (const { file } of maps) {
    try {
      images.push(await store.upload(world, file));
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      return fail(maps.length > 1 ? `${file.name}: ${why}. No map was added.` : why);
    }
  }
  const now = store.getState();
  if (now.status !== "ready") return fail(GONE);
  const ids = newMapIds(
    now.set,
    maps.map((m) => m.name),
  );
  const there: NewMap["where"] =
    where.kind === "inside"
      ? { kind: "inside", parent: where.parent, at }
      : {
          kind: "ocean",
          world: { id: world, newName: "newName" in where.world ? where.world.newName : undefined },
          at,
        };
  const made = maps.map(({ name }, i) => ({
    id: ids[i],
    name,
    image: images[i],
    scale: scaleFor(images[i].width),
  }));
  const problem = store.run(
    maps.length === 1 ? `Add ${maps[0].name}` : `Add ${maps.length} maps`,
    where.kind === "inside" && where.pin
      ? addMapAtPin(made[0], where.parent, where.pin, findMap(before.set, where.parent)?.map.pins)
      : addMaps(made, there),
  );
  if (problem) return fail(problem);
  return { ids, grown: maps.flatMap(({ file }, i) => grewTooBig(file, images[i].bytes) ?? []) };
}
