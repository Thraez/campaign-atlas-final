/** A failed build or scan in words the DM can act on, each with where to look. */
import path from "node:path";
import type {
  HiddenGround,
  ResolvedKind,
  ShipReason,
} from "../../../src/atlas/content/resolveCampaign";
import { scanContentFolder } from "../../../src/atlas/content/scanContentFolder";
import { hasVaultSourceMarker } from "../../../src/atlas/import/vaultSourceMarker";
import { says } from "../../../src/editor/model/campaignNames";
import { reason } from "../../../src/editor/model/whyHidden";
import type { Finding } from "../../../src/editor/publish/types";
import { archivedOnly } from "../archivedNames";
import { namesSaidToPlayers } from "../hiddenNames";
import { playerResolution } from "../playerResolution";
import { MISSING_ARTIFACT_MSG, MSG } from "../publishScan";
import { readContentFiles } from "../readContentFiles";
import { MISSING_ARTIFACT_EXIT } from "../scanRegistry";
import type { ScanReport } from "../scanReport";
import { shippingNamesOf } from "../shippingNames";
import { unknownVaultNames } from "../vaultNames";
import { contentFolder, knownByTarget, locate, readText, type Content } from "./content";
import { isPublic } from "./hiddenParts";

/** The rest of a long list says nothing new. */
const MAX_FINDINGS = 30;

/** What `build-atlas.ts` refuses, by its exit code. */
const BUILD: Record<number, string> = {
  1: "Something in the atlas's files isn't right.",
  2: "Two things have the same id.",
  3: "A visibility isn't one the atlas knows, so it can't tell who may see this.",
  4: "A picture or sound that players need is missing.",
  5: "Something players see names a relationship with something hidden.",
  6: "An area players see belongs to something hidden.",
  7: "A route players see belongs to something hidden.",
  8: "A note players read links to something hidden from them.",
  9: "A picture or sound is of a type browsers can't show.",
  10: "Something hidden has the same name as something players see. Rename one of them.",
  11: "A world has a setting for a note that isn't there.",
  12: "The name of something hidden would reach players.",
  22: "Two sound areas on a map can't be told apart.",
};

/** A line that already says it to the DM (exit 8, R-81). */
const VAULT_LINK = /^(?:entity "[^"]+"|map text): ((?:The link|This note) .*)$/;

function unique(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  return findings
    .filter((f) => {
      const key = JSON.stringify([
        f.message,
        f.campaign,
        f.file,
        f.line,
        f.target,
        f.file ? "" : f.detail,
      ]);
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, MAX_FINDINGS);
}

/**
 * A name the build may not ship that is a campaign's: another one's, or part of
 * this one's own. The thing `locate` would find has the same name by chance.
 */
function campaignName(c: Content, detail: string, failed?: string): Finding | null {
  const name = /: (?:title|id) "(.+)"$/.exec(detail)?.[1];
  if (!name) return null;
  const own = c.campaigns.find((x) => x.id === failed);
  const other = c.campaigns.find((x) => x !== own && x.name.toLowerCase() === name.toLowerCase());
  const message = other
    ? `The campaign "${other.name}" has the name of something else in the atlas too, so other players would read it. Give the campaign another name under Campaigns.`
    : own && says(own.name, name)
      ? `The name of the campaign "${own.name}" gives away "${name}", which its players don't know yet. Give the campaign another name under Campaigns.`
      : null;
  return message === null ? null : { message, detail, campaign: own?.name };
}

const NOUN: Partial<Record<ResolvedKind, string>> = {
  region: "area",
  layer: "picture",
  sound: "sound",
};

/**
 * A name that something hidden has too, by the build's own list: what is hidden,
 * from whom and why. Fog and hidden areas hide things nobody marked DM only.
 */
function sharedName(c: Content, detail: string, campaign?: string): string | null {
  const r = c.resolved.find((x) => x.campaign === campaign);
  if (!r) return null;
  const at = playerResolution(c.loaded.model, r).collisionMessages.indexOf(detail);
  if (at < 0) return null;
  const { name, hidden, shipped } = r.collisions[at];
  const { worlds } = c.loaded.model;
  const maps = worlds.flatMap((w) => w.maps);
  const title = (kind: ResolvedKind, id: string) =>
    kind === "world"
      ? worlds.find((w) => w.world.id === id)?.world.name
      : c.known.find((k) => k.target.kind === kind && k.names[0] === id)?.names[1];
  const called = ({ kind, id }: { kind: ResolvedKind; id: string }) =>
    `the ${NOUN[kind] ?? kind} ${title(kind, id) ?? id}`;
  const players = `the players of ${c.campaigns.find((x) => x.id === campaign)?.name ?? campaign}`;
  const whyOf = (
    list: readonly { id: string; ships: boolean; reason: ShipReason; over?: HiddenGround }[],
    id: string,
  ) => list.flatMap((v) => (v.id === id && !v.ships ? [reason(v.reason, v.over)] : []))[0];
  if (hidden.kind === "layer") {
    const id = hidden.id.slice(0, hidden.id.indexOf("/"));
    const other = maps.find((m) => m.id === id)?.name ?? id;
    return `The map ${other} is hidden from ${players}, but ${called(shipped)}, which they see, uses the same picture. ${whyOf(r.maps, id) ?? ""} Give one of them another picture, or show both.`;
  }
  const lists = { map: r.maps, region: r.regions, route: r.routes, sound: r.sound, note: r.notes };
  const why = hidden.kind === "world" ? "They see no map of it yet." : whyOf(lists[hidden.kind], hidden.id); // prettier-ignore
  const what = called(hidden);
  return `${what[0].toUpperCase()}${what.slice(1)} is hidden from ${players}, but ${called(shipped)}, which they see, has the name "${name}" too. ${why ?? ""} Show both to them, or give one of the two another name.`;
}

const saidIn = new WeakMap<Content, Map<string, ReturnType<typeof namesSaidToPlayers>>>();

/** The hidden names each note says to its players, by the build's own rules. Read once for all findings. */
function saidToPlayers(c: Content, campaign: string | undefined, withParts: boolean) {
  const made = saidIn.get(c) ?? new Map<string, ReturnType<typeof namesSaidToPlayers>>();
  saidIn.set(c, made);
  const key = JSON.stringify([campaign, withParts]);
  const known = made.get(key);
  if (known) return known;
  const { model, notes } = c.loaded;
  const { contentRoot } = c.cfg;
  const { excluded } = scanContentFolder(readContentFiles(contentRoot, contentRoot), c.cfg);
  const all = [...notes.map((n) => n.note), ...excluded];
  const worlds = withParts
    ? model.worlds
    : model.worlds.map((w) => ({ ...w, hiddenParts: undefined }));
  const said = namesSaidToPlayers(
    {
      model: { ...model, worlds },
      notes,
      excluded,
      isArchived: archivedOnly(contentRoot, contentRoot, c.cfg),
      dmNames: unknownVaultNames(c.root, null, all, () => shippingNamesOf(c.loaded).names),
      isPublic: isPublic(c),
    },
    notes.filter((n) => !n.note.isSecret),
    campaign,
  );
  made.set(key, said);
  return said;
}

/** The ids of the notes whose players read this name: a link to what is hidden is only "…". */
const sayersOf = (c: Content, name: string, campaign: string | undefined, withParts = true) =>
  new Set(
    [...saidToPlayers(c, campaign, withParts)].flatMap(([note, names]) =>
      names.some((n) => n.toLowerCase() === name.toLowerCase()) ? [note.id] : [],
    ),
  );

/** Where a hidden name reaches players: the note that says it, what the name is of, and what to change. */
function saidName(c: Content, detail: string, failed?: string): Partial<Finding> | null {
  const name =
    /: (?:title|id|alias) "(.+)"$/.exec(detail)?.[1] ??
    /^DERIVED LEAK .* :: "(.+)" \((?:title|id|alias) of .*\)$/.exec(detail)?.[1];
  if (!name) return null;
  const sayers = sayersOf(c, name, failed);
  const where = locate(c, detail, failed, sayers);
  const { target } = where;
  const gets = (k: { shipsTo: ReadonlySet<string> }) =>
    failed === undefined ? k.shipsTo.size > 0 : k.shipsTo.has(failed);
  const reader = target && knownByTarget(c.known)(target);
  const at = c.loaded.notes.find((n) => target?.kind === "note" && n.note.id === target.note);
  if (!at || !reader || !gets(reader) || !sayers.has(at.note.id)) return where;
  const { note } = at;
  const hidden = c.known.find((k) => !gets(k) && k.names.some((n) => n.toLowerCase() === name.toLowerCase())); // prettier-ignore
  const kind = hidden?.target.kind;
  const what = kind === undefined ? null : kind === "region" ? "area" : kind;
  const whose = what ? `Players don't get that ${what}.` : "That name is hidden from players.";
  const orShow = what ? `, or show them that ${what}` : "";
  const there = hasVaultSourceMarker(note.atlas) ? " in Obsidian and sync again" : "";
  // Only a ticked part has it: neither the open text nor the properties do.
  const isPart = !sayersOf(c, name, failed, false).has(note.id);
  const message = isPart
    ? `A hidden part you ticked in ${note.title} says "${name}". ${whose} Take the tick off in Hidden parts, or change the sentence${there}${orShow}.`
    : `The note ${note.title} says "${name}". ${whose} Change the sentence${there}${orShow}.`;
  return { ...where, message };
}

/** Findings of a player build that ended with `code`. `campaign` when it built only that one. */
export function explainBuild(
  c: Content,
  code: number,
  lines: string[],
  campaign?: string,
): Finding[] {
  const message = BUILD[code] ?? "The player site can't be built.";
  const end = lines.lastIndexOf("Nothing written.");
  const said = end < 0 ? lines : lines.slice(0, end);
  // The refusal: its headline, and what it lists below.
  let head = said.length - 1;
  while (head > 0 && /^\s/.test(said[head])) head--;
  const headline = said[head] ?? "";
  const failed = c.campaigns.find((x) => headline.startsWith(`campaign ${x.id}: `))?.id ?? campaign;
  const listed = said.slice(head + 1);
  const errors = said.filter((l) => /^\s*✗/.test(l));
  const hints = said.filter(
    (l) => /^\s*!/.test(l) && /leak|invalid|missing|duplicate|unsupported|not found/i.test(l),
  );
  const about = [errors, listed, hints].find((l) => l.length > 0) ?? [headline];
  return unique(
    about.map((l) => {
      const detail = l.trim().replace(/^[✗!]\s*/, "");
      const named = code === 12 ? campaignName(c, detail, failed) : null;
      if (named) return named;
      const shared = code === 10 ? sharedName(c, detail, failed) : null;
      const said = code === 12 ? saidName(c, detail, failed) : null;
      const own = code === 8 ? VAULT_LINK.exec(detail)?.[1] : undefined;
      return {
        message: own ?? shared ?? said?.message ?? message,
        ...(own ? {} : { detail }),
        campaign: c.campaigns.find((x) => x.id === failed)?.name,
        ...(said ?? locate(c, detail, failed)),
      };
    }),
  );
}

const REDACTED_LINK =
  /^\s*! (?:entity "([^"]+)"|map text): wikilink "(.+)" resolves to \S+ entity ".*" — spoiler leak, redacted/;

/** Warnings of a build that passed: each link it took out because its target is hidden. */
export function hiddenLinkWarnings(c: Content, lines: string[]): Finding[] {
  const found = new Map<string, { note: string; target: string; campaigns: string[] }>();
  let campaign = "";
  for (const l of lines.flatMap((x) => x.split("\n"))) {
    const at = /^--- campaign (\S+) ---$/.exec(l.trim())?.[1];
    if (at) campaign = c.campaigns.find((x) => x.id === at)?.name ?? at;
    const [, note = "", target] = REDACTED_LINK.exec(l) ?? [];
    if (!target) continue;
    const key = JSON.stringify([note, target]);
    const one = found.get(key) ?? { note, target, campaigns: [] };
    if (campaign && !one.campaigns.includes(campaign)) one.campaigns.push(campaign);
    found.set(key, one);
  }
  return [...found.values()].map(({ note, target, campaigns }) => {
    const k = c.known.find((x) => x.target.kind === "note" && x.target.note === note);
    const title =
      c.loaded.notes.find((n) => n.note.id === note)?.note.title ??
      (note || "A name or label on a map");
    const whose = campaigns.length > 0 ? ` of ${campaigns.join(" and ")}` : "";
    const line = k
      ? readText(c.root, k.file)
          .split("\n")
          .findIndex((x) => x.includes(`[[${target}`))
      : -1;
    return {
      message: `${title} links to "${target}", which is hidden from the players${whose}. They see "…" in place of the link.`,
      ...(k ? { file: k.file, target: k.target } : {}),
      line: line < 0 ? undefined : line + 1,
    };
  });
}

/** A map picture that is only too big with its fog on, which the build bakes in as PNG. */
function foggedTooBig(c: Content, line: string): string | null {
  const [, size, limit, id] =
    /\.fog\.png :: ([\d.]+ MB) > ([\d.]+ MB) :: map "([^"]+)"/.exec(line) ?? [];
  if (!id) return null;
  const maps = c.loaded.model.worlds.flatMap((w) => w.maps);
  const name = maps.find((m) => m.id === id)?.name ?? id;
  return `The picture of ${name} is too big to publish with its fog on it: ${Number.parseFloat(size)} MB, and it may be ${Number.parseFloat(limit)} MB. Fog makes the file bigger. Use a picture with fewer pixels, or show the map without fog.`;
}

/**
 * `check-vault-content` in one box for each thing to do: the notes from the vault, the ticks of
 * other notes that give a hidden text away, and what else it refuses. Null when it lists nothing.
 */
function vaultFindings(c: Content, lines: readonly string[]): Finding[] | null {
  const items = lines.flatMap((l) => /^\s*✗ (.+)$/.exec(l)?.[1] ?? []);
  if (items.length === 0) return null;
  const folder = `${contentFolder(c.root, c.cfg)}/`;
  const noteAt = new Map(c.loaded.notes.map((n) => [n.file.replaceAll("\\", "/"), n.note]));
  const vaultNotes: NonNullable<Finding["vaultNotes"]> = [];
  const ticks = new Set<string>();
  const others: string[] = [];
  const isNote = (i: string) => i.startsWith(folder) && /\.md$/i.test(i);
  const linked = lines.findIndex((l) => /symlink\(s\) in content/.test(l));
  const links = new Set(linked < 0 ? [] : lines.slice(linked).map((l) => l.trim().slice(2)));
  for (const i of items.filter((x) => isNote(x) && !links.has(x))) {
    const title = noteAt.get(i)?.title ?? `${path.posix.basename(i, ".md")} (in the archive)`;
    vaultNotes.push({ path: i.slice(folder.length), title });
  }
  const theirs = new Set(vaultNotes.map((n) => noteAt.get(folder + n.path)?.id));
  for (const i of items.filter((x) => !isNote(x) || links.has(x))) {
    if (!/\/_atlas\/world\.yaml: /.test(i)) others.push(i);
    else {
      const id = /note "([^"]+)"/.exec(i)?.[1];
      if (id === undefined) others.push(i);
      // The ticks of the vault's notes go with them.
      else if (!theirs.has(id))
        ticks.add([...noteAt.values()].find((n) => n.id === id)?.title ?? id);
    }
  }
  const count = vaultNotes.length;
  return [
    ...(count > 0
      ? [
          {
            message: `${count === 1 ? "1 note" : `${count} notes`} came from your vault, and this atlas is public. Make it private, or remove ${count === 1 ? "it" : "them"}.`,
            vaultNotes,
          },
        ]
      : []),
    ...(ticks.size > 0
      ? [
          {
            message:
              "The atlas is public, and a short hidden text could be guessed from what is kept of its tick. Open Hidden parts and press Forget, or take the tick off, in these notes:",
            names: [...ticks],
          },
        ]
      : []),
    ...(others.length > 0
      ? [
          {
            message:
              "The atlas is public, and these can't be checked for notes from your vault. Whoever set the atlas up can help.",
            detail: others.join("\n"),
          },
        ]
      : []),
  ];
}

/** Findings of one failed scan. */
export function explainScan(c: Content, r: ScanReport): Finding[] {
  const campaign = c.campaigns.find((x) => x.id === r.campaign)?.name;
  if (r.code === MISSING_ARTIFACT_EXIT) {
    return [{ message: MISSING_ARTIFACT_MSG, detail: r.lines.join("\n").trim(), campaign }];
  }
  const vault = r.scan === "check-vault-content" ? vaultFindings(c, r.lines) : null;
  if (vault) return vault;
  const said = r.lines.filter(
    // The size check also lists what is only worth knowing.
    (l) => l.trim() && (r.scan !== "audit-assets" || /\(error\)|:: FAIL$/.test(l)),
  );
  const found = said.filter((l) => /^\s/.test(l));
  return unique(
    (found.length > 0 ? found : said.length > 0 ? said : [r.label]).map((l) => {
      const scan =
        r.scan !== "check-no-secrets"
          ? r.scan
          : /EDITOR LEAK/.test(l)
            ? "check-no-secrets-editor"
            : "check-no-secrets-dm";
      const said = scan === "check-derived-secrets" ? saidName(c, l.trim(), r.campaign) : null;
      const message = foggedTooBig(c, l) ?? said?.message ?? MSG[scan];
      return { ...(said ?? locate(c, l, r.campaign)), message, detail: l.trim(), campaign };
    }),
  );
}
