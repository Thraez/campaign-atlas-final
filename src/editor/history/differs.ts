/** What differs in one of the atlas's own files between an earlier version and now, in sentences. */
import { parseSourceText, readSourcePath, type SourceSet } from "@/atlas/content/v2SourceSet";
import type {
  AtlasFileV2,
  CampaignFileV2,
  MapState,
  MapV2,
  WorldFileV2,
} from "@/atlas/content/schemaV2";
import { allMaps } from "../model/commands";
import { soundName } from "../model/sound";
import type { VersionFile } from "./api";
import type { Now, Version } from "./restore";
import { listWords } from "./words";

/** The order of the fields in a file says nothing. */
const plain = (v: unknown) =>
  JSON.stringify(v ?? null, (_, x: unknown) =>
    typeof x === "object" && x !== null && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );
const same = (a: unknown, b: unknown) => plain(a) === plain(b);

const STATE: Record<MapState, string> = {
  open: "found",
  fogged: "found, with fog",
  unknown: "not found",
};

function campaignDiffers(
  then: CampaignFileV2,
  now: CampaignFileV2,
  mapName: (id: string) => string,
): string[] {
  const out: string[] = [];
  if (then.name !== now.name) out.push(`The campaign was called "${then.name}".`);
  if (then.notes !== now.notes) {
    out.push(
      then.notes === "hidden"
        ? "Its notes were hidden until you showed them."
        : "Its notes were shown if the note says players.",
    );
  }
  for (const id of new Set([...Object.keys(then.maps), ...Object.keys(now.maps)])) {
    const [a, b] = [then, now].map((c) => (Object.hasOwn(c.maps, id) ? c.maps[id] : undefined));
    const [was, is] = [a, b].map((m) => STATE[m?.state ?? "unknown"]);
    if (was !== is) out.push(`${mapName(id)} was ${was}. Now it is ${is}.`);
    else if (a?.state === "fogged" && !same(a, b)) out.push(`The fog on ${mapName(id)} was different.`); // prettier-ignore
  }
  return out;
}

/** What is on a map, by a key that stays the same when it is changed. */
function itemsOf(map: MapV2, noteTitle: (id: string) => string) {
  const seen = new Map<string, number>();
  const items: [key: string, name: string, thing: unknown][] = [
    ...(map.pins ?? []).map((p): [string, string, unknown] => {
      const nth = (seen.get(p.note) ?? 0) + 1;
      seen.set(p.note, nth);
      return [`pin ${p.note} ${nth}`, `the pin of ${p.label ?? noteTitle(p.note)}`, p];
    }),
    ...(map.regions ?? []).map((r): [string, string, unknown] => [
      `area ${r.id}`,
      `the area ${r.name || "without a name"}`,
      r,
    ]),
    ...(map.routes ?? []).map((r): [string, string, unknown] => [
      `route ${r.id}`,
      `the route ${r.name || "without a name"}`,
      r,
    ]),
    ...(map.sound ?? []).map((s): [string, string, unknown] => [
      `sound ${s.id}`,
      `the sound ${soundName(map, s)}`,
      s,
    ]),
  ];
  return new Map(items.map(([key, name, thing]) => [key, { name, thing }]));
}

/** The parts of a world file that aren't maps. */
const PARTS: readonly [keyof WorldFileV2, string][] = [
  ["calendar", "the calendar"],
  ["water", "the water"],
  ["credits", "how picture credits are shown"],
  ["assetCredits", "the picture credits"],
  ["notes", "who sees some of the notes, their pictures or where they belong"],
  ["import", "the folders for new notes"],
  ["vaultFolders", "who gets the notes of your vault's folders"],
  ["hiddenParts", "which hidden parts of notes players see"],
];

function worldDiffers(
  then: WorldFileV2,
  now: WorldFileV2,
  noteTitle: (id: string) => string,
): string[] {
  const out: string[] = [];
  if (then.world.name !== now.world.name) out.push(`The world was called "${then.world.name}".`);
  const nowMaps = new Map(now.maps.map((m) => [m.id, m]));
  const thenMaps = new Set(then.maps.map((m) => m.id));
  const gone = then.maps.filter((m) => !nowMaps.has(m.id));
  const added = now.maps.filter((m) => !thenMaps.has(m.id));
  if (gone.length > 0) out.push(`Only then: the map ${listWords(gone.map((m) => m.name))}.`);
  if (added.length > 0) out.push(`Only now: the map ${listWords(added.map((m) => m.name))}.`);
  for (const a of then.maps) {
    const b = nowMaps.get(a.id);
    if (!b || same(a, b)) continue;
    const [was, is] = [itemsOf(a, noteTitle), itemsOf(b, noteTitle)];
    const on = b.name;
    const names = (xs: { name: string }[]) => listWords(xs.map((x) => x.name));
    const only = [...was].filter(([k]) => !is.has(k)).map(([, x]) => x);
    const fresh = [...is].filter(([k]) => !was.has(k)).map(([, x]) => x);
    const other = [...was].filter(([k, x]) => is.has(k) && !same(x.thing, is.get(k)!.thing)).map(([, x]) => x); // prettier-ignore
    if (only.length > 0) out.push(`Only then on ${on}: ${names(only)}.`);
    if (fresh.length > 0) out.push(`Only now on ${on}: ${names(fresh)}.`);
    if (other.length > 0) out.push(`Different on ${on}: ${names(other)}.`);
    const own = ({ pins: _p, regions: _r, routes: _o, sound: _s, ...rest }: MapV2) => rest;
    if (!same(own(a), own(b))) {
      out.push(`${on} itself was different: its name, pictures, place, settings or who sees it.`);
    }
  }
  const parts = PARTS.filter(([key]) => !same(then[key], now[key])).map(([, words]) => words);
  if (parts.length > 0) out.push(`Different: ${listWords(parts)}.`);
  return out;
}

function atlasDiffers(
  then: AtlasFileV2,
  now: AtlasFileV2,
  mapName: (id: string) => string,
  nameOf: (what: "campaigns" | "worlds", id: string) => string,
) {
  const out: string[] = [];
  for (const [what, word] of [
    ["campaigns", "campaign"],
    ["worlds", "world"],
  ] as const) {
    const only = (when: string, a: AtlasFileV2, b: AtlasFileV2) => {
      const ids = a[what].filter((id) => !b[what].includes(id));
      if (ids.length > 0) {
        out.push(`Only ${when}: the ${word} ${listWords(ids.map((id) => nameOf(what, id)))}.`);
      }
    };
    only("then", then, now);
    only("now", now, then);
  }
  const [{ sound: heard, ...looked }, { sound, ...looks }] = [then.ocean, now.ocean];
  if (!same(looked, looks)) out.push("The size or look of the ocean was different.");
  if (!same(heard, sound)) {
    if (!sound) out.push("The sea had a sound then.");
    else if (!heard) out.push("The sea had no sound then.");
    else out.push("The sound of the sea, or who hears it, was different.");
  }
  const [was, is] = [then, now].map((a) => new Map(a.onOcean.map((p) => [p.map, p])));
  const list = (words: string, ids: string[]) => {
    if (ids.length > 0) out.push(`${words}: ${listWords(ids.map(mapName))}.`);
  };
  list("On the ocean only then", [...was.keys()].filter((id) => !is.has(id))); // prettier-ignore
  list("On the ocean only now", [...is.keys()].filter((id) => !was.has(id))); // prettier-ignore
  list("In another place then", [...was.keys()].filter((id) => is.has(id) && !same(was.get(id), is.get(id)))); // prettier-ignore
  return out;
}

/**
 * Empty for a note, for a file that is there only then or only now, and for a
 * difference there are no words for: the file's own lines then say it.
 */
export function differsInWords(file: VersionFile, version: Version, now: Now): string[] {
  const at = readSourcePath(file.path);
  if (!at || file.text === null) return [];
  const old = parseSourceText(file.path, file.text);
  if (!old) return [];
  const sets: SourceSet[] = [now.set, version.set];
  const mapName = (id: string) =>
    sets.flatMap(allMaps).find(({ map }) => map.id === id)?.map.name ?? id;
  const noteTitle = (id: string) =>
    [...now.notes, ...version.notes].find((n) => n.id === id)?.title ?? id;
  if (at.kind === "atlas") {
    const nameOf = (what: "campaigns" | "worlds", id: string) =>
      sets.flatMap((s) =>
        what === "worlds"
          ? (s.worlds.get(id)?.world.name ?? [])
          : (s.campaigns.get(id)?.name ?? []),
      )[0] ?? id;
    return atlasDiffers(old as AtlasFileV2, now.set.atlas, mapName, nameOf);
  }
  if (at.kind === "world") {
    const w = now.set.worlds.get(at.id);
    return w ? worldDiffers(old as WorldFileV2, w, noteTitle) : [];
  }
  const c = now.set.campaigns.get(at.id);
  // A deleted campaign: against one that had found nothing.
  const none = { ...(old as CampaignFileV2), maps: {} };
  return campaignDiffers(old as CampaignFileV2, c ?? none, mapName);
}
