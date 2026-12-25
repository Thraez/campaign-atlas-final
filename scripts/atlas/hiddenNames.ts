/**
 * The names that players may not read, and where their notes say one all the same (R-118).
 *
 * `mustNotShipSecrets` and `namesKeptBack` are what the build and `check-derived-secrets` refuse in
 * a finished site. `namesSaidToPlayers` looks for exactly those in notes that aren't built yet, so
 * that Sync can warn before a publish stops.
 */
import type { AtlasModel, ModelNote } from "../../src/atlas/content/atlasModel";
import {
  stripDmBlocks,
  stripDmFromShippingString,
  stripSecretMarkers,
} from "../../src/atlas/content/dmMarkup";
import { withShownParts } from "../../src/atlas/content/hiddenParts";
import { looseNameKey } from "../../src/atlas/content/looseNameKey";
import { redactPartLinks, redactSecretLinks } from "../../src/atlas/content/projectEntityForPlayer";
import type { Note } from "../../src/atlas/content/readNote";
import { normalizePath, resolveCampaign } from "../../src/atlas/content/resolveCampaign";
import { vaultNameOf } from "../../src/atlas/content/vaultFileName";
import { hasVaultSourceMarker } from "../../src/atlas/import/vaultSourceMarker";
import { nameKey, spacedName, twinNames } from "./archivedNames";
import type { MustNotShipFile } from "./build/campaignStore";
import { noteLinkContext } from "./noteLinks";
import { openProperties } from "./openTexts";
import { isReportableName, secretNames, textSearch, type SecretEntry } from "./secretSearch";
import { hiddenPinLabels, shippingNamesOf, type ShippingNames } from "./shippingNames";
import { namesNotInAtlas } from "./vaultNames";

/**
 * A must-not-ship set as secret entries: its ids and names and every other
 * campaign's name (each as the vault's secret names are filtered), and its
 * paths through `normalizePath`. Other campaigns' ids aren't words to look
 * for ("main" is too common): `foreignCampaignRefs` checks them by structure.
 * The build checks every campaign store with these before writing it; the
 * scan, from the file.
 */
export function mustNotShipSecrets(
  m: Pick<MustNotShipFile, "ids" | "names" | "paths" | "otherCampaigns">,
  source: string,
): SecretEntry[] {
  const out: SecretEntry[] = [
    ...secretNames(m.ids, source, "id"),
    ...secretNames([...m.names, ...m.otherCampaigns.map((c) => c.name)], source),
    ...m.paths
      .map(normalizePath)
      .filter((p) => p.length > 0)
      .map((name) => ({ name, source, field: "path" as const })),
  ];
  const seen = new Set<string>();
  return out.filter((s) => {
    const key = `${s.field === "path" ? "p" : "n"}:${s.name.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** What `namesKeptBack` needs to know of the atlas and the vault. */
export interface KeptBackFrom {
  /** The notes the build reads. */
  read: readonly Note[];
  /** Those of them that are secret, and every note the build never reads. */
  secret: readonly Note[];
  /** Of `secret`: deleted in the editor. A name one shares with a note in `shipping` is none. */
  archived: ReadonlySet<Note>;
  shipping: readonly Note[];
  /** What players get from maps, areas, routes and the like. */
  shown: () => ShippingNames;
  /** The names only the vault's DM notes have, less those of `shipping`. */
  vaultOnly: (shipping: () => readonly string[]) => readonly string[];
  vaultOnlySource: string;
}

/** Every name of a note that players don't get. `check-derived-secrets` says which and why. */
export function namesKeptBack(from: KeptBackFrom): SecretEntry[] {
  // Obsidian allows one file name in two folders: a player note's is no secret.
  // Nor is its id, which is in the atlas as written.
  const open = from.read.filter((n) => !n.isSecret);
  const openNames = new Set(
    open.flatMap((n) => [n.title, ...n.aliases, vaultNameOf(n.atlas) ?? ""]).map(looseNameKey),
  );
  const openIds = new Set(open.map((n) => nameKey(n.id)));
  // Nor is what players get from a map, an area, a route and the like.
  const isShownElsewhere = (name: string) =>
    from.shown().names.some((n) => looseNameKey(n) === looseNameKey(name));

  const secrets: SecretEntry[] = [];
  for (const note of from.secret) {
    const rel = note.relPath;
    const { title, id } = note;
    const twin = from.archived.has(note) ? twinNames(note, from.shipping) : new Set<string>();
    const isReportable = (name: string) => isReportableName(name) && !twin.has(nameKey(name));
    if (isReportable(title)) {
      secrets.push({ name: title, source: rel, field: "title" });
    }
    // Also a frontmatter title with dashes and underscores read as spaces,
    // as prose often writes such a name ("Khal-Azum Rift" / "Khal Azum Rift").
    const spaced = spacedName(title);
    if (spaced !== title && isReportable(spaced)) {
      secrets.push({ name: spaced, source: rel, field: "title" });
    }
    if (isReportable(id)) {
      secrets.push({ name: id, source: rel, field: "id" });
    }
    for (const alias of note.aliases) {
      if (isReportable(alias)) {
        secrets.push({ name: alias, source: rel, field: "alias" });
      }
    }
    const vaultName = vaultNameOf(note.atlas);
    if (
      vaultName &&
      isReportableName(vaultName) &&
      !openNames.has(looseNameKey(vaultName)) &&
      !openIds.has(nameKey(vaultName)) &&
      !isShownElsewhere(vaultName)
    ) {
      secrets.push({ name: vaultName, source: rel, field: "alias" });
    }
  }
  // The ids of what ships are in the atlas as written, so they can't be searched for.
  const shippedIds = new Set<string>();
  const vaultOnly = from.vaultOnly(() => {
    const { names, ids } = from.shown();
    for (const id of ids) shippedIds.add(nameKey(id));
    return names;
  });
  for (const name of vaultOnly) {
    if (isReportableName(name) && !shippedIds.has(nameKey(name))) {
      secrets.push({ name, source: from.vaultOnlySource, field: "title", textOnly: true });
    }
  }
  // De-duplicate ignoring case (the scan does); keep the first source for the report.
  const seen = new Set<string>();
  return secrets.filter((s) => {
    const key = s.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** An atlas as it is, or as a Sync would leave it. */
export interface AtlasThen {
  model: Pick<AtlasModel, "worlds" | "campaigns">;
  /** Every note the build would read. */
  notes: readonly ModelNote[];
  excluded: readonly Note[];
  isArchived: (excluded: Note) => boolean;
  /** The names of the vault's hidden notes. */
  dmNames: readonly string[];
  isPublic: boolean;
}

/**
 * For each of these notes the hidden names that its players would read in its text and properties:
 * a publish stops on each. A link to something hidden is none, since they get "…" for it. A note in
 * `asked` that no player gets yet is read as if they did. `only`: the players of that campaign.
 */
export function namesSaidToPlayers(
  atlas: AtlasThen,
  asked: readonly ModelNote[],
  only?: string,
): Map<Note, string[]> {
  const { notes, excluded, dmNames, isPublic } = atlas;
  const { campaigns } = atlas.model;
  const model = atlas.model as AtlasModel;
  const out = new Map<Note, string[]>();
  for (const { id: campaign } of asked.length > 0 ? campaigns : []) {
    if (only !== undefined && campaign !== only) continue;
    const r = resolveCampaign(model, notes, campaign);
    // As the build decides: an id ships only when every note with that id does.
    const kept = new Set(r.notes.flatMap((v) => (v.ships ? [] : [v.id])));
    const secret = new Map(notes.map(({ note }) => [note.id, note.isSecret]));
    const mine = asked.filter(({ note }) => !kept.has(note.id) || secret.get(note.id) === true);
    if (mine.length === 0) continue;
    const read = notes.map((n) => n.note);
    const shown = shippingNamesOf({ model, notes: [...notes], warnings: [] }, campaign);
    const vaultOnly = (shipping: () => readonly string[]) =>
      namesNotInAtlas(dmNames, [...read, ...excluded], shipping);
    const secrets = [
      ...mustNotShipSecrets(
        { ...r.mustNotShip, paths: [], otherCampaigns: campaigns.filter((c) => c.id !== campaign) },
        "",
      ),
      ...namesKeptBack({
        read,
        secret: [...read.filter((n) => n.isSecret), ...excluded],
        archived: new Set(excluded.filter(atlas.isArchived)),
        shipping: read.filter((n) => !kept.has(n.id)),
        shown: () => shown,
        vaultOnly,
        vaultOnlySource: "",
      }),
    ];
    const noteNames = new Set(read.flatMap((n) => [n.title, ...n.aliases, n.id]).map(looseNameKey));
    const links = noteLinkContext(
      read.map((n) => ({ ...n, isSecret: kept.has(n.id) })),
      excluded,
      [
        ...vaultOnly(() => shown.names),
        // A hidden map, area or pin is no link either.
        ...[...r.mustNotShip.names, ...hiddenPinLabels(model, r)].filter(
          (n) => !noteNames.has(looseNameKey(n)),
        ),
      ],
    );
    const texts = mine.map(({ world, note }) => {
      const w = model.worlds.find((x) => x.world.id === world);
      const fromVault = hasVaultSourceMarker(note.atlas);
      const { body } = withShownParts(note, w?.hiddenParts, isPublic, (text, to) =>
        redactPartLinks(text, links, { fromVault, locked: to !== "everyone" }),
      );
      return [
        stripSecretMarkers(stripDmBlocks(body).text),
        ...openProperties(note, (id) => !kept.has(id), w?.calendar).map(stripDmFromShippingString),
      ]
        .map((t) => redactSecretLinks(t ?? "", links).text)
        .join(BETWEEN);
    });
    // Few names are in any of them, so the long list is gone through once.
    const found = textSearch(textSearch(secrets)(texts.join(BETWEEN), "text"));
    mine.forEach(({ note }, i) => {
      const own = new Set(
        [note.title, note.id, ...note.aliases, vaultNameOf(note.atlas) ?? ""].map(looseNameKey),
      );
      const names = found(texts[i], "text")
        .map((s) => s.name)
        .filter((n) => !own.has(looseNameKey(n)));
      if (names.length > 0) {
        out.set(note, [...new Set([...(out.get(note) ?? []), ...names])].sort());
      }
    });
  }
  return out;
}

/** Keeps a name from being read across two texts. */
const BETWEEN = "\n\u0001\n";
