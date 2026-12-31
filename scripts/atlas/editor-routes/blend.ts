/**
 * The live preview of maps that blend into the sea (R-122, ADR-0009). It runs
 * the build's own engine: `planBlend` and `applyBlend` for a picture (engine 2:
 * `planShore` and `paintShore`), and `MapBlender` for the sea's colour. So what
 * the DM tunes is what is built.
 *
 * With `into: land` it is `fadeEdge` for a picture, and nothing for the sea.
 *
 * The recipe comes with the request, saved or not. Nothing is written: what is
 * made stays in memory, for as long as there is room.
 *
 * This is the DM's own view, so it has no fog. What players get is made by the
 * build, after the fog; the player preview shows that.
 */
import fs from "node:fs";
import sharp from "sharp";
import type { MapDocument, MapLayer, OceanPlacement } from "../../../src/atlas/content/schema";
import { validateBlendV2, type BlendV2 } from "../../../src/atlas/content/schemaV2";
import {
  isSafeWorldId,
  readMapImagePath,
  readSourceFile,
  worldFile,
} from "../../../src/atlas/content/v2SourceSet";
import type { DevRoute, DevRouteReply } from "../../vite-plugin-atlas-save";
import {
  fadeEdge,
  imageOf,
  isSoft,
  MapBlender,
  pixelsOf,
  refuseTooLarge,
  seedOf,
  type CanvasSea,
} from "../build/blendMaps";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { applyBlend, planBlend, WORK_SIDE, type BlendPlan } from "../ocean/blendPicture";
import type { Pixels } from "../ocean/grid";
import { paintShore } from "../ocean/paintShore";
import { fadingGround, type FadingMap } from "../ocean/landEdge";
import { blendRecipe, landRecipe } from "../ocean/recipe";
import type { SeaSample } from "../ocean/seaTint";
import { planShore, type Shore, type ShorePlan } from "../ocean/shore";
import { stripImageMetadata } from "../pngMetadata";
import { editorReply, EditorRouteError, hashOf, insideRoot, readEditorConfig } from "./contentRoot";
import { imageRoute } from "./image";

/** The picture while a slider moves: both the steps and the picture are this long at most. */
export const QUICK_SIDE = 640;
/** The longest side of the picture once the slider rests. The build has no such limit. */
export const FULL_SIDE = 4096;

/** Keeps what was used last, up to `room` (in whatever `sizeOf` counts). */
class Kept<T> {
  private items = new Map<string, T>();
  private used = 0;
  constructor(
    private room: number,
    private sizeOf: (v: T) => number = () => 1,
  ) {}
  get(key: string): T | undefined {
    const v = this.items.get(key);
    if (v === undefined) return undefined;
    this.items.delete(key);
    this.items.set(key, v);
    return v;
  }
  put(key: string, v: T): T {
    const was = this.items.get(key);
    if (was !== undefined) this.used -= this.sizeOf(was);
    this.items.delete(key);
    this.items.set(key, v);
    this.used += this.sizeOf(v);
    for (const [k, old] of this.items) {
      if (this.used <= this.room || k === key) break;
      this.items.delete(k);
      this.used -= this.sizeOf(old);
    }
    return v;
  }
}

const MB = 1024 * 1024;

interface Source {
  /** The bytes as the build ships them, without metadata. */
  bytes: () => Buffer;
  hash: string;
  width: number;
  height: number;
}
/** Per picture, small enough to keep: its hash and size, and its pixels at the steps' sizes. */
const sources = new Kept<Source>(200);
const pixels = new Kept<Pixels>(80 * MB, (p) => p.data.length);
const pictures = new Kept<Buffer>(160 * MB, (b) => b.length);
const seas = new Kept<SeaSample>(400);
/** Engine 2: the coasts of a picture, each a megabyte or two. */
const shores = new Kept<Shore>(200 * MB, (s) => 1000 + (s.far?.data.byteLength ?? 0)); // prettier-ignore

/** This one can't be shown blended; the others can. */
const NO_PICTURE = ["CantBlend", "NotFound", "PathRefused"];
const refuse = (why: string) => new EditorRouteError(422, "CantBlend", why);

/** The picture at `rel`, which is checked here: a map image inside the content folder. */
async function readSource(contentRoot: string, rel: unknown): Promise<Source> {
  if (typeof rel !== "string" || !readMapImagePath(rel)) {
    const why = rel
      ? `The picture ${String(rel)} isn't a file in its world's images folder, so it can't be blended.`
      : "The picture has no file.";
    throw new EditorRouteError(403, "PathRefused", why);
  }
  const abs = insideRoot(contentRoot, rel);
  const file = fs.statSync(abs, { throwIfNoEntry: false });
  if (!file?.isFile()) throw new EditorRouteError(404, "NotFound", `The file ${rel} is missing.`);
  const key = `${abs} ${file.mtimeMs} ${file.size}`;
  const kept = sources.get(key);
  if (kept) return kept;
  const bytes = () => {
    const stripped = stripImageMetadata(fs.readFileSync(abs));
    if (!stripped?.ok) throw refuse(`This picture can't be read: ${stripped?.reason ?? "unknown"}`);
    return Buffer.from(stripped.bytes);
  };
  const read = bytes();
  const { width = 0, height = 0 } = await imageSize(read);
  return sources.put(key, { bytes, hash: hashOf(read).slice("sha256:".length), width, height });
}

async function imageSize(bytes: Buffer) {
  return sharp(bytes)
    .metadata()
    .catch(() => {
      throw refuse("This picture can't be read.");
    });
}

function readBlend(raw: unknown): BlendV2 {
  const read = validateBlendV2(raw);
  if (read.ok === false) {
    const { path, message } = read.errors[0];
    throw new EditorRouteError(400, "InvalidBody", `${path} ${message}`);
  }
  return read.value;
}

const sourceKey = (s: Source, blend: BlendV2) => JSON.stringify([s.hash, blendRecipe(blend)]);

/** The picture at `side` at most, for the steps. */
async function shrunk(s: Source, side: number): Promise<Pixels> {
  try {
    refuseTooLarge(s.width, s.height);
  } catch (e) {
    throw refuse(`This picture can't be blended: ${(e as Error).message}.`);
  }
  const key = `${s.hash} ${side}`;
  return pixels.get(key) ?? pixels.put(key, await pixelsOf(s.bytes(), side));
}

/** The last one made: a picture is asked for its coast first and painted with the rest right after. */
let lastPlan: { key: string; plan: ShorePlan } | null = null;

/** Engine 2: what a picture's coasts are, worked out at `side`. They are kept, the rest is large. */
async function planSoft(s: Source, blend: BlendV2, side: number): Promise<ShorePlan> {
  const key = `${sourceKey(s, blend)} ${side}`;
  if (lastPlan?.key === key) return lastPlan.plan;
  const plan = planShore(await shrunk(s, side), blendRecipe(blend), seedOf(s.hash));
  lastPlan = { key, plan };
  shores.put(key, plan.shore);
  return plan;
}

const shoreOf = async (s: Source, blend: BlendV2, side: number): Promise<Shore> =>
  shores.get(`${sourceKey(s, blend)} ${side}`) ?? (await planSoft(s, blend, side)).shore;

/** The steps' result for a picture, worked out at `side`. Its sea is kept. */
async function plan(s: Source, blend: BlendV2, side: number): Promise<BlendPlan> {
  const small = await shrunk(s, side);
  const made = planBlend(small, blendRecipe(blend), seedOf(s.hash));
  if (side === WORK_SIDE) seas.put(sourceKey(s, blend), made.sea);
  return made;
}

/** One picture blended, as a PNG: at its own size up to `FULL_SIDE`, or `quick` and small. */
export async function handleBlendPicture(root: string, body: unknown): Promise<DevRouteReply> {
  const { path: rel, blend: raw, quick, on } = (body ?? {}) as Record<string, unknown>;
  const blend = readBlend(raw);
  const { contentRoot } = readEditorConfig(root);
  const source = await readSource(contentRoot, rel);
  const side = quick === true ? QUICK_SIDE : FULL_SIDE;
  const planSide = Math.min(side, WORK_SIDE);
  let key = `${sourceKey(source, blend)} ${side}`;
  let paint: (whole: Pixels) => Promise<void>;
  const land = landRecipe(blend);
  if (land) {
    const { map, layer } = checkFades(on);
    key = JSON.stringify([source.hash, "land", land, map.id, fadingGround(map, layer), side]);
    paint = async (whole) => {
      try {
        fadeEdge(whole, land, map, layer);
      } catch (e) {
        throw refuse(`It can't fade like this: ${(e as Error).message}.`);
      }
    };
  } else if (isSoft(blend)) {
    const { round, key: with_ } = await roundOf(contentRoot, source, blend, planSide, on);
    key += JSON.stringify(with_);
    paint = async (whole) => paintShore(whole, await planSoft(source, blend, planSide), round);
  } else paint = async (whole) => applyBlend(whole, await plan(source, blend, planSide));
  let bytes = pictures.get(key);
  if (!bytes) {
    await shrunk(source, planSide);
    // A picture no larger than the steps work at is already here, whole.
    const small = Math.max(source.width, source.height) <= WORK_SIDE;
    const kept = pixels.get(`${source.hash} ${small ? Math.min(side, WORK_SIDE) : side}`);
    const whole = kept
      ? { ...kept, data: Uint8Array.from(kept.data) }
      : await pixelsOf(source.bytes(), side);
    await paint(whole);
    // Quick to pack, not small: it only goes to this computer's own browser.
    bytes = pictures.put(key, await imageOf(whole).png({ compressionLevel: 1 }).toBuffer());
  }
  return {
    status: 200,
    bytes,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  };
}

/** A blended picture and its place on its map. `path` is the picture's, in the content folder. */
export interface BlendedLayer {
  id: string;
  path: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity?: number;
  blend: BlendV2;
  /** Its recipe is changing right now: a rough sea soon, not the right one later. */
  quick?: boolean;
}

/** Engine 2: the map a picture lies on, as its other pictures change its water. */
export interface PictureOn {
  /** The picture's own id. */
  layer: string;
  /** How much of the grain shows (`OceanV2`). */
  texture?: number;
  map: { width: number; wrapX?: boolean; layers: BlendedLayer[] };
}

/** What a picture of engine 2 is painted with: the build's own answer for this map. */
async function roundOf(
  contentRoot: string,
  source: Source,
  blend: BlendV2,
  side: number,
  asked: unknown,
) {
  const {
    layer: id,
    texture,
    map,
  } = checkOn(asked) ?? {
    layer: "",
    texture: undefined,
    map: {
      width: source.width,
      layers: [
        { id: "", path: "", x: 0, y: 0, width: source.width, height: source.height, blend },
      ] as BlendedLayer[],
    },
  };
  const blender = blenderFor({ texture });
  const found = new Map<MapLayer, Shore>();
  const layers: MapLayer[] = [];
  let own: MapLayer | undefined;
  for (const l of map.layers) {
    const layer = l as unknown as MapLayer;
    layers.push(layer);
    if (l.id === id) {
      own = layer;
      found.set(layer, await shoreOf(source, blend, side));
      continue;
    }
    const recipe = readBlend(l.blend);
    if (!isSoft(recipe)) continue;
    try {
      found.set(layer, await shoreOf(await readSource(contentRoot, l.path), recipe, WORK_SIDE));
    } catch (e) {
      if (!(e instanceof EditorRouteError) || !NO_PICTURE.includes(e.code)) throw e;
    }
  }
  if (!own) throw badBody();
  return blender.roundOf({ map: { ...map, layers } as unknown as MapDocument, shores: found }, own);
}

/** Nothing it is asked for here is kept on disk. */
const blenderFor = (ocean: Partial<SeaRequest["ocean"]>) =>
  new MapBlender({ worlds: [], ocean: ocean as never }, { get: (_, make) => make() });

function checkOn(raw: unknown): PictureOn | null {
  if (raw === undefined || raw === null) return null;
  const on = raw as PictureOn;
  const good =
    typeof on.layer === "string" &&
    isShare(on.texture) &&
    numbers(on.map, "width") &&
    Array.isArray(on.map.layers) &&
    on.map.layers.every((l) => numbers(l, "x", "y", "width", "height"));
  if (!good) throw badBody();
  return on;
}

/** `into: land`: the picture's own id, and its map with all its pictures, which say what fades. */
export interface FadesOn {
  layer: string;
  map: Omit<FadingMap, "layers"> & {
    id: string;
    layers: (FadingMap["layers"][number] & { id: string })[];
  };
}

function checkFades(raw: unknown) {
  const on = (raw ?? {}) as FadesOn;
  const layers = Array.isArray(on.map?.layers) ? on.map.layers : [];
  const layer = layers.find((l) => l?.id === on.layer);
  const sized = [on.map, ...layers].every((o) => numbers(o, "width", "height") && o.width > 0 && o.height > 0); // prettier-ignore
  const good = typeof on.map?.id === "string" && sized && layers.every((l) => numbers(l, "x", "y"));
  if (!good || !layer) throw badBody();
  return { map: on.map, layer };
}

const numbers = (o: unknown, ...keys: string[]) =>
  !!o && keys.every((k) => Number.isFinite((o as Record<string, unknown>)[k]));
const isShare = (v: unknown) =>
  v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1);

/** What the sea of one view is made of: its maps, with where their blended pictures lie. */
export interface SeaRequest {
  /** The map in view, or null for the ocean. */
  view: string | null;
  ocean: { width?: number; height?: number; color?: string; reach?: number; texture?: number };
  onOcean: OceanPlacement[];
  maps: {
    id: string;
    width: number;
    height: number;
    wrapX?: boolean;
    oceanColor?: string;
    /** Only the blended ones. */
    layers: BlendedLayer[];
  }[];
}

const badBody = () => new EditorRouteError(400, "InvalidBody", "the sea can't be read");

function checkSea(body: unknown): SeaRequest {
  const r = (body ?? {}) as SeaRequest;
  const { reach, color, texture, width, height } = r.ocean ?? {};
  const good =
    Array.isArray(r.maps) &&
    Array.isArray(r.onOcean) &&
    [width, height].every((v) => v === undefined || (Number.isFinite(v) && v > 0)) &&
    isShare(reach) &&
    isShare(texture) &&
    (color === undefined || typeof color === "string") &&
    r.onOcean.every((p) => numbers(p, "x", "y", "scale", "rotation")) &&
    r.maps.every(
      (m) =>
        numbers(m, "width", "height") &&
        (m.oceanColor === undefined || typeof m.oceanColor === "string") &&
        Array.isArray(m.layers) &&
        m.layers.every((l) => numbers(l, "x", "y", "width", "height")),
    );
  if (!good) throw badBody();
  return r;
}

/** The colour of the sea round the maps of one view, and its place. `sea: null`: nothing gives it any. */
export async function handleBlendSea(root: string, body: unknown): Promise<DevRouteReply> {
  const { view, ocean, onOcean, maps } = checkSea(body);
  const { contentRoot } = readEditorConfig(root);
  const blender = blenderFor(ocean ?? {});
  const docs: MapDocument[] = [];
  for (const m of maps) {
    const layers: MapLayer[] = [];
    for (const l of m.layers) {
      const blend = readBlend(l.blend);
      // It lies on land, and gives the sea nothing.
      if (landRecipe(blend)) continue;
      const layer = l as unknown as MapLayer;
      try {
        const source = await readSource(contentRoot, l.path);
        if (isSoft(blend)) {
          const side = l.quick === true ? QUICK_SIDE : WORK_SIDE;
          blender.ships(layer, { shore: await shoreOf(source, blend, side) });
        } else {
          const kept = seas.get(sourceKey(source, blend));
          blender.ships(layer, { sea: kept ?? (await plan(source, blend, WORK_SIDE)).sea });
        }
      } catch (e) {
        // Its original shows, and the picture's own request says why.
        if (!(e instanceof EditorRouteError) || !NO_PICTURE.includes(e.code)) throw e;
      }
      layers.push(layer);
    }
    docs.push({ ...m, layers } as unknown as MapDocument);
  }
  const put = (bytes: Buffer) => `data:image/webp;base64,${bytes.toString("base64")}`;
  let sea: CanvasSea | null;
  if (view === null) sea = await blender.oceanSea(docs, onOcean, put);
  else {
    const map = docs.find((m) => m.id === view);
    if (!map) throw badBody();
    sea = await blender.mapSea(map, put);
  }
  return { status: 200, json: { sea } };
}

export const blendPictureRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.blendPicture,
  takesBuildLock: false,
  body: { maxBytes: 2 * MB },
  handle: ({ root, body }) => editorReply(() => handleBlendPicture(root, body)),
};

export const blendSeaRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.blendSea,
  takesBuildLock: false,
  body: { maxBytes: 16 * MB },
  handle: ({ root, body }) => editorReply(() => handleBlendSea(root, body)),
};

/**
 * A picture that fades into the land, by its place in the world file: the DM's own `/atlas` build has
 * the originals (`dmMapFiles.ts`). The original itself when it can't fade: the editor says why. Also
 * when its place isn't in the world file: that is broken, or the id was changed since the last build.
 * `path` says which picture that is.
 */
export const blendedImageRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.blendedImage,
  takesBuildLock: false,
  body: null,
  handle: (req) =>
    editorReply(async () => {
      const [world, mapId, layerId] = ["world", "map", "layer"].map((k) => req.url.searchParams.get(k) ?? ""); // prettier-ignore
      if (!isSafeWorldId(world)) throw new EditorRouteError(403, "PathRefused", "that isn't a world"); // prettier-ignore
      const { contentRoot } = readEditorConfig(req.root);
      const file = insideRoot(contentRoot, worldFile(world));
      const source = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      const read = readSourceFile(worldFile(world), source);
      const maps = read.ok && read.value.kind === "world" ? read.value.file.maps : [];
      const map = maps.find((m) => m.id === mapId);
      const layer = map?.layers.find((l) => l.id === layerId);
      const rel = layer ? `${world}/_atlas/${layer.src}` : (req.url.searchParams.get("path") ?? "");
      if (map && layer?.blend && landRecipe(layer.blend)) {
        try {
          return await handleBlendPicture(req.root, { path: rel, blend: layer.blend, on: { layer: layerId, map } }); // prettier-ignore
        } catch (e) {
          if (!(e instanceof EditorRouteError) || !NO_PICTURE.includes(e.code)) throw e;
        }
      }
      const url = new URL(req.url);
      url.search = new URLSearchParams({ path: rel }).toString();
      return imageRoute.handle({ ...req, url });
    }),
};
