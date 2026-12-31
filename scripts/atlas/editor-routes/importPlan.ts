/**
 * What a Sync or a paste would do (R-65), as the lines the DM ticks, and the
 * writes for the ticked ones. The rules are the sync engine's
 * (`src/atlas/sync/sync.ts`); the atlas side comes from the source files on
 * disk, not from a DM build that may be old. Nothing here writes.
 */
import fs from "node:fs";
import path from "node:path";
import {
  categoryForType,
  CATEGORIES,
  KNOWN_ENTITY_TYPES,
} from "../../../src/atlas/content/entityCategory";
import { parseFrontmatter } from "../../../src/atlas/content/frontmatter";
import { rewriteFrontmatter } from "../../../src/atlas/content/frontmatterRewrite";
import { readNote, type Note } from "../../../src/atlas/content/readNote";
import { scanContentFolder, type ContentFile } from "../../../src/atlas/content/scanContentFolder";
import type {
  EntityVisibility,
  ImportFolderConfig,
  ResolvedLink,
} from "../../../src/atlas/content/schema";
import type { VisibilityValue, WorldFileV2 } from "../../../src/atlas/content/schemaV2";
import { noteProblem, unreadableNote } from "../../../src/atlas/content/noteSource";
import { stripDmBlocks } from "../../../src/atlas/content/dmMarkup";
import { hiddenFromPlayers } from "../../../src/atlas/content/hiddenParts";
import { fileStem } from "../../../src/atlas/content/vaultFileName";
import { findWikilinks } from "../../../src/atlas/content/parseWikilinks";
import type { ProjectionContext } from "../../../src/atlas/content/projectEntityForPlayer";
import { checkSourceTexts, type SourceSet } from "../../../src/atlas/content/v2SourceSet";
import { isPlayerVisible, isValidVisibility } from "../../../src/atlas/content/visibility";
import {
  buildImportChanges,
  ImportCommitError,
} from "../../../src/atlas/import/buildImportChanges";
import {
  askedVisibility,
  updateStagingRow,
  type StagingRow,
} from "../../../src/atlas/import/stagingState";
import { hasLocalEdits, moveSyncEntry, type SyncMap } from "../../../src/atlas/import/syncMap";
import {
  chosenFor,
  folderKey,
  pictureFolder,
  stricterRule,
  vaultFolderRule,
  wholeVaultButton,
  type FolderRule,
  type SyncedFolders,
} from "../../../src/atlas/import/vaultFolders";
import { makeIgnore } from "../../../src/atlas/import/ignoreRules";
import { losesPlayers } from "../../../src/atlas/sync/lineEffects";
import { defaultVisibilityForVaultPath } from "../../../src/atlas/import/inferType";
import { unknownDmMarks } from "../../../src/atlas/import/unknownDmMarks";
import { cleanV2Note } from "../../../src/atlas/import/v2Note";
import { isUnchecked, linksOutOf, withVisibilityOnly } from "../../../src/atlas/import/vaultRecord";
import { hasVaultSourceMarker } from "../../../src/atlas/import/vaultSourceMarker";
import { looseNameKey } from "../../../src/atlas/content/looseNameKey";
import { ConflictError, hashContent } from "../../../src/atlas/save/localFsSave";
import type {
  HoldReason,
  ImportCheck,
  ImportLine,
  ImportPick,
  ImportRequest,
  LeftOutPicture,
  NoteChoice,
  NoteDraft,
  UnsurePicture,
} from "../../../src/atlas/sync/importLine";
import {
  commitSync,
  existingFileReader,
  imageEmbeds,
  mayReachPlayers,
  planFiles,
  planSync,
  stagingContext,
  SyncMapNotWritableError,
  worldEntities,
  type GoneNote,
  type SyncWorld,
} from "../../../src/atlas/sync/sync";
import { VaultScanError, type SyncSource } from "../../../src/atlas/sync/vaultPort";
import { archivedOnly } from "../archivedNames";
import { namesSaidToPlayers } from "../hiddenNames";
import { editorConfigFile } from "../liveContent";
import { loadAtlasModel } from "../loadAtlasModel";
import { isAttachment } from "../../../src/atlas/content/attachment";
import { linksIn, noteLinkContext } from "../noteLinks";
import { readContentFiles } from "../readContentFiles";
import { shippingNamesOf } from "../shippingNames";
import { LeftOutUnreadableError, readLeftOut } from "../syncLeftOut";
import { takeOutForPlayers, takeOutLinks, takeOutNames, type TakeOut } from "../takeOutNames";
import {
  forgetLost,
  lookAtVault,
  readVaultMemory,
  saveVaultMemory,
  vaultNow,
  vaultPaths,
  VaultMemoryUnreadableError,
  sawFolder,
  type VaultLook,
  type VaultRules,
} from "../vaultMemory";
import {
  collectVaultNames,
  hasVaultNames,
  namesNotInAtlas,
  notWholeText,
  saveVaultNames,
  unknownVaultNames,
  vaultNamesWith,
  worldsWithOldVaultNames,
  type OldNamesWhy,
  type VaultNames,
} from "../vaultNames";
import {
  createV2VaultPort,
  fromLogical,
  toLogical,
  v2SyncAllowed,
  type StagedImport,
  type V2VaultPort,
} from "../v2VaultPort";
import {
  EditorRouteError,
  hashOf,
  readEditorConfig,
  readSourceFiles,
  type EditorConfig,
} from "./contentRoot";
import { withNewIds } from "./newAddress";

/** The atlas side: every note on disk, and the world's file. */
interface AtlasSide {
  cfg: EditorConfig;
  files: ContentFile[];
  /** Every world's notes, and those in folders the build skips. */
  notes: Note[];
  excluded: Note[];
  set: SourceSet;
  world: WorldFileV2;
  worldId: string;
  /** The DM's choice per vault folder, as saved. */
  vaultFolders: unknown;
  engine: SyncWorld;
  port: V2VaultPort;
}

interface Planned {
  check: ImportCheck;
  atlas: AtlasSide;
  source: SyncSource | null;
  rows: Map<string, StagingRow>;
  gone: Map<string, GoneNote>;
  /** The lines that only take a note's players away, and what is written then. */
  hides: Map<string, HideNote>;
  /** The names of the vault's DM-only notes; `importRuns.ts` keeps them. */
  vaultNames?: VaultLook["found"];
  /** Takes out what is DM only once the atlas has `coming` too. */
  takeOutBeside: (coming: Note[]) => TakeOut;
  /** This is the vault the world's notes came from, maybe on another computer. */
  seenBefore: boolean;
  /** With `vaultNames`: what the check found of the vault as a whole. */
  look?: VaultLook;
}

/** A note that loses its players, and nothing else (R-118). */
interface HideNote {
  /** Its atlas file, from the content root. */
  path: string;
  /** Its entry in the sync map, once a move is recorded. */
  vaultRelPath: string;
  /** Who the vault says may see it now. */
  asks: string;
}

const refuse = (status: number, code: string, detail: string) =>
  new EditorRouteError(status, code, detail);

const visibilityOf = (n: Note) =>
  n.isSecret && isPlayerVisible(n.visibility) ? "dm" : n.visibility;

const worldOf = (contentPath: string) => contentPath.split("/")[0];

function readAtlasSide(root: string, worldId: string, draftFolders?: unknown): AtlasSide {
  const cfg = readEditorConfig(root);
  const checked = checkSourceTexts(readSourceFiles(cfg.contentRoot));
  if (checked.ok === false) {
    const { file, message } = checked.issues[0];
    throw refuse(409, "BadAtlas", `The atlas has a mistake to fix first. ${file}: ${message}`);
  }
  const world = checked.set.worlds.get(worldId);
  if (!world) throw refuse(400, "NoWorld", "Choose the world the notes go to.");

  const files = readContentFiles(cfg.contentRoot, cfg.contentRoot);
  const { notes, excluded } = scan(files, cfg);
  const mine = notes.filter((n) => worldOf(n.relPath) === worldId);
  const folders = [
    ...new Set(
      mine.map((n) => n.relPath.split("/")).flatMap((p) => (p.length === 3 ? [p[1]] : [])),
    ),
  ];
  const textOf = new Map(files.map((f) => [f.contentPath, f.raw]));
  const port = createV2VaultPort({
    root,
    contentRoot: cfg.contentRoot,
    world: worldId,
    notes: mine.map((n) => ({ id: n.id, text: textOf.get(n.relPath)! })),
  });
  // The names of the vault's folders stay out of a public repository, so the panel sends them.
  const vaultFolders = v2SyncAllowed(root)
    ? world.vaultFolders
    : (draftFolders ?? world.vaultFolders);
  const engine: SyncWorld = {
    worldId,
    importConfig: world.import ?? usualFolders(mine),
    ...worldEntities(
      {
        worlds: [...checked.set.worlds.values()].map((w) => w.world),
        entities: notes.map((n) => ({
          id: n.id,
          world: worldOf(n.relPath),
          sourcePath: toLogical(n.relPath),
          type: n.type ?? "note",
          visibility: visibilityOf(n),
        })),
      } as unknown as Parameters<typeof worldEntities>[0],
      worldId,
    ),
    // Read from the source files just now, so an empty world is really empty.
    dmBuildSize: Math.max(1, notes.length),
    v2: {
      hasPicture: port.hasPicture,
      folders,
      folderRule: vaultFolderRule(vaultFolders),
      hasSettings: (id) => hasSettings(world, id),
    },
  };
  return {
    cfg,
    files,
    notes,
    excluded,
    set: checked.set,
    world,
    worldId,
    vaultFolders,
    engine,
    port,
  };
}

function scan(files: ContentFile[], cfg: EditorConfig) {
  try {
    return scanContentFolder(files, cfg);
  } catch (e) {
    throw refuse(
      409,
      "BadAtlas",
      `One of the atlas's own notes can't be read. ${(e as Error).message}`,
    );
  }
}

/** Without import folders in world.yaml: where the world keeps notes of a type, else its category's folder. */
function usualFolders(notes: Note[]): ImportFolderConfig {
  const byType = new Map<string, Map<string, number>>();
  const add = (key: string, folder: string) => {
    const counts = byType.get(key) ?? new Map<string, number>();
    byType.set(key, counts.set(folder, (counts.get(folder) ?? 0) + 1));
  };
  for (const n of notes) {
    const parts = n.relPath.split("/");
    if (parts.length !== 3 || !n.type) continue;
    add(n.type, parts[1]);
    add(`category:${categoryForType(n.type)}`, parts[1]);
  }
  const most = (key: string) =>
    [...(byType.get(key) ?? [])].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const folderOf = (type: string) => {
    const category = categoryForType(type);
    return (
      most(type) ??
      most(`category:${category}`) ??
      CATEGORIES.find((c) => c.id === category)!.folder
    );
  };
  const types = new Set([...KNOWN_ENTITY_TYPES, ...notes.flatMap((n) => (n.type ? [n.type] : []))]);
  return {
    folders: Object.fromEntries([...types].map((t) => [t, folderOf(t)])),
    defaultFolder: folderOf("lore"),
  };
}

const VAULT_ERRORS: Record<string, string> = {
  VaultNotFound: "There is no folder at that path. Check the vault folder.",
  VaultNotDirectory: "That path is a file, not a folder. Check the vault folder.",
  VaultTooLarge: "That is too much text to read at once. Set some folders to Don't read.",
};

export async function planImport(root: string, req: ImportRequest): Promise<Planned> {
  const atlas = readAtlasSide(root, req.world, req.vault?.sees);
  // The whole atlas is read for it, so once.
  let shipped: readonly string[] | undefined;
  const shipping = () => (shipped ??= readShipping());
  const readShipping = (): readonly string[] => {
    try {
      return shippingNamesOf(
        loadAtlasModel(
          atlas.cfg.contentRoot,
          JSON.parse(fs.readFileSync(path.join(root, editorConfigFile(root)), "utf8")),
          { root: fs.realpathSync(root) },
        ),
      ).names;
    } catch {
      return []; // An atlas that can't be read: every such name counts as hidden.
    }
  };
  if (req.vault) {
    const inVault = (p: string) => fs.existsSync(path.join(req.vault!.root, ...p.split("/")));
    const memory = forgetLost(memoryOf(root, req.world), req.vault.forget ?? []);
    const vault = vaultPaths(req.vault.root);
    const never = req.vault.ignore;
    const rules: VaultRules = { saved: atlas.vaultFolders, never, ignored: makeIgnore(never) };
    const synced = Object.entries(await atlas.port.loadSyncMap(req.world).catch(() => ({}) as SyncMap)); // prettier-ignore
    const forPlayers = synced.filter(([p, e]) => e.vaultAsks === "folder:player" && inVault(p));
    const now = vaultNow(memory, vault, rules, forPlayers.map(([p]) => p)); // prettier-ignore
    const rule = vaultFolderRule(atlas.vaultFolders, now);
    atlas.engine.v2!.folderRule = rule;
    const leftOut = leftOutOf(root, req.world);
    const source: SyncSource = {
      vaultRoot: req.vault.root,
      candidateFolders: req.vault.folders,
      ignoreGlobs: req.vault.ignore,
      skips: (relPath) => rule(relPath) === "skip",
      pictureFolder: pictureFolder(atlas.vaultFolders, now),
      isThere: inVault,
    };
    const ctx = stagingContext(atlas.engine);
    const read = async (port: V2VaultPort, recheck?: ReadonlySet<string>) => {
      try {
        // Always a dry run: a ticked rename is recorded with the rest.
        const plan = await planSync(port, atlas.engine, source, { dryRun: true, recheck });
        const rows = plan.rows.map((r) => {
          const key = r.vaultRelPath!;
          const choice = req.choices && Object.hasOwn(req.choices, key) ? req.choices[key] : null;
          // A note the atlas has is changed in the editor, not on its way in.
          return choice && r.rowKind !== "update" ? withChoice(atlas, r, choice, ctx) : r;
        });
        return { plan, rows };
      } catch (e) {
        if (e instanceof VaultScanError) {
          throw refuse(400, "Vault", VAULT_ERRORS[e.message] ?? "The vault can't be read.");
        }
        throw refuse(409, "SyncMap", `Sync can't start: ${(e as Error).message}`);
      }
    };
    const first = await read(atlas.port);
    const unread = atlas.port.unread();
    // `resolvedVisibility` doesn't depend on what is taken out. What the atlas hides now counts as
    // hidden until it is written and shown: a line may wait, or be unticked.
    const hiddenNow = (r: StagingRow) => {
      const was = atlas.engine.entityMeta?.get(r.resolvedId)?.visibility;
      return !shown(r.resolvedVisibility) || (was !== undefined && !shown(was));
    };
    const hides = namesRule(root, atlas, rule, req.vault.sees);
    const inNotes = collectVaultNames(
      source.vaultRoot,
      hides,
      new Set(first.rows.filter(hiddenNow).map((r) => r.vaultRelPath!)),
    );
    const seenBefore = await isSeenBefore(atlas, source.vaultRoot, first.rows);
    const look = lookAtVault(memory, vault, rules, now, inNotes, {
      rule: hides,
      hadNames: hasVaultNames(root, req.world),
      isWhole: req.vault.whole === true,
      saidGone: req.vault.gone,
      followed: first.rows.flatMap((r) => r.renamedFrom ?? []),
      sure: first.rows.flatMap((r) =>
        first.plan.guessed.has(r.vaultRelPath!) ? [] : (r.renamedFrom ?? []),
      ),
    });
    const { found } = look;
    const open = new Set(found.open.map(looseNameKey));
    const goneNames = look.goneNames.filter((n) => !open.has(looseNameKey(n)));
    const vaultNames = { ...found, names: [...new Set([...found.names, ...goneNames])].sort() };
    const dmNames = vaultNamesWith(root, req.world, vaultNames, look.why === null);
    const dmNamesBeside = (notes: Note[]) => namesNotInAtlas(dmNames, notes, shipping);
    const takeOut = remover(atlas, dmNamesBeside)([]);
    // Again, with every note as the atlas's copy would have it: a name that is DM only
    // now, or no longer, is a change of the notes that link to it.
    const cleaned = new Map(
      await Promise.all(
        first.rows.map(async (r) => {
          const was = atlas.engine.entityMeta?.get(r.resolvedId)?.visibility;
          const shown = [r.resolvedVisibility as EntityVisibility, was ?? "dm"];
          return [r.vaultRelPath!, await cleanedRow(r, takeOut, shown)] as const;
        }),
      ),
    );
    const unchecked = new Set(
      atlas.notes.filter((n) => !n.isSecret && isUnchecked(n.atlas)).map((n) => n.id),
    );
    // Such a note's hash is of the whole vault text, links and all: a renamed one is found by it.
    // So is a hidden note's, which its folder may show to players now.
    const wholeText = new Set([
      ...unchecked,
      ...atlas.notes.filter((n) => n.isSecret).map((n) => n.id),
    ]);
    const cleanHashes = new Map(
      first.rows.map((r) => [r.vaultHash, cleaned.get(r.vaultRelPath!)!.vaultHash]),
    );
    const { plan, rows: secondRows } = await read(
      {
        ...atlas.port,
        scanVault: async () =>
          Object.fromEntries([...cleaned].map(([key, r]) => [key, r.cleanText])),
        loadSyncMap: async (world) =>
          Object.fromEntries(
            Object.entries(await atlas.port.loadSyncMap(world)).map(([p, e]) => {
              const approvedHash = wholeText.has(e.id)
                ? (cleanHashes.get(e.approvedHash) ?? e.approvedHash)
                : e.approvedHash;
              return [p, { ...e, approvedHash }];
            }),
          ),
      },
      unchecked,
    );
    const staged = new Map(
      secondRows.map((r) => {
        const { rawContent, linksOut } = cleaned.get(r.vaultRelPath!)!;
        // The DM chose nothing for the folder it was moved to, so it waits for a tick.
        const included = r.included && folderAboveOf(atlas, r) === undefined;
        return [r.vaultRelPath!, { ...r, rawContent, linksOut, included }];
      }),
    );
    const rows = await withNewIds(root, atlas, staged);
    // A note the scan skipped (too large, unreadable) is still there.
    const gone = plan.gone.filter(
      (g) => !fs.existsSync(path.join(source.vaultRoot, ...g.vaultRelPath.split("/"))),
    );
    const moved = [...rows.values()].some((r) => r.renamedFrom !== undefined);
    // An empty or moved folder doesn't say that every note was deleted (R-97).
    const otherVault = gone.length > 0 && !seenBefore && !moved;
    const unsurePictures = await unsurePicturesOf(atlas, source, rows);
    const goneLines = new Map(otherVault ? [] : gone.map((g) => [`gone:${g.vaultRelPath}`, g]));
    const planned = await finishPlan(
      atlas,
      source,
      rows,
      goneLines,
      dmNamesBeside,
      vaultNames.open,
      unread.length > 0,
      unsurePictures,
      v2SyncAllowed(root),
    );
    const looseNotes = vault.files.filter(
      (f) => !f.includes("/") && /\.md$/i.test(f) && !rules.ignored(f),
    );
    return {
      ...planned,
      check: {
        ...planned.check,
        // Not in the stamp: an untick must not make the list count as changed.
        lines: planned.check.lines.map((l) =>
          l.ticked && l.mark !== undefined && leftOut.has(l.mark)
            ? { ...l, ticked: false, leftOut: true }
            : l,
        ),
        ...(otherVault && { otherVault }),
        ...unsureOf(
          atlas.vaultFolders,
          now.lost,
          rule,
          rows,
          [...unsurePictures.values()].flat().flatMap((p) => p.at),
          sawFolder(memory),
        ),
        ...(looseNotes.length > 0 && { looseNotes }),
        ...(unread.length > 0 && { unread }),
      },
      vaultNames,
      look,
      seenBefore,
    };
  }
  const drafts = req.drafts ?? [];
  const staged = await planFiles(
    atlas.port,
    atlas.engine,
    drafts.map((d) => ({ filename: d.filename, raw: titled(d) })),
  );
  const ctx = stagingContext(atlas.engine);
  const rows = new Map(
    staged.map((row, i) => [drafts[i].key, withChoice(atlas, row, drafts[i], ctx)]),
  );
  return finishPlan(atlas, null, rows, new Map(), (notes) => {
    try {
      return unknownVaultNames(root, null, notes, shipping);
    } catch {
      return []; // A damaged list: the publish check says so.
    }
  });
}

/** What the last check saw of the vault. A damaged file stops this one: it says what was hidden. */
function memoryOf(root: string, world: string) {
  try {
    return readVaultMemory(root, world);
  } catch (e) {
    if (e instanceof VaultMemoryUnreadableError) throw refuse(409, "VaultMemory", e.message);
    throw e;
  }
}

/** Keeps what a check found of the vault as a whole, and says what the DM has to know of that. */
export function rememberVault(
  root: string,
  { atlas, vaultNames, look, seenBefore, check }: Planned,
): ImportCheck["notWhole"] {
  if (!vaultNames || !look) return undefined;
  const { why, memory } = look;
  const { worldId } = atlas;
  // First: with a list and no memory, the next check couldn't tell what is missing.
  if (memory) saveVaultMemory(root, worldId, memory);
  saveVaultNames(root, worldId, vaultNames, { seenBefore, why, choices: atlas.world.vaultFolders });
  if (!hasVaultNames(root, worldId)) return undefined;
  if (why === null) return oldNameSaid(look.renamed, check);
  const stops = worldsWithOldVaultNames(root, atlas.cfg.contentRoot).includes(worldId);
  const canSay = why === "unsure" || "missing" in why;
  // Without a stop: only that the names of notes that are gone stay hidden. The rest is said already.
  if (!stops && (why === "unsure" || !canSay || check.otherVault)) return undefined;
  const deleted = why !== "unsure" && "missing" in why && why.deleted ? why.missing : undefined;
  return { why: notWholeText(why, true), stops, canSay, ...(deleted && { deleted }) };
}

/** The old name of a renamed note stays hidden without a word, until a note for players says it. */
function oldNameSaid(
  renamed: VaultLook["renamed"],
  { lines, saysHidden = [] }: ImportCheck,
): ImportCheck["notWhole"] {
  const said = new Set(
    [...lines.flatMap((l) => l.hiddenNames ?? []), ...saysHidden.flatMap((n) => n.names)].map(
      looseNameKey,
    ),
  );
  const deleted = Object.entries(renamed).flatMap(([p, names]) =>
    names.some((n) => said.has(looseNameKey(n))) ? [p] : [],
  );
  if (deleted.length === 0) return undefined;
  const one = deleted.length === 1;
  const why = `${deleted.map(fileStem).join(", ")} ${one ? "has another name" : "have other names"} in your vault now, but a note for players still says the old ${one ? "one" : "ones"}. If players may read ${one ? "it" : "them"}, press "${wholeVaultButton(deleted)}".`;
  return { why, stops: false, canSay: true, deleted };
}

/** What the DM has to choose for again, for the panel and the command to say. */
function unsureOf(
  saved: unknown,
  lost: readonly string[],
  rule: FolderRule,
  rows: ReadonlyMap<string, StagingRow>,
  pictures: readonly string[],
  /** An earlier check saw this folder. */
  was: (folder: string) => boolean,
): Pick<ImportCheck, "lostFolders" | "unsureFolders" | "unsureNotes"> {
  const asChosen = vaultFolderRule(saved);
  const isUnsure = (p: string) => asChosen(p) === "players" && rule(p) !== "players";
  const notes = [...rows.keys()].filter(isUnsure);
  // The new ones they are in as well, so that a choice for the highest covers what comes into it.
  const wasThere = (folder: string) =>
    was(folder) || lost.some((l) => folderKey(l).startsWith(`${folderKey(folder)}/`));
  const upFrom = (folder: string): string[] =>
    isUnsure(`${folder}/x.md`) && !wasThere(folder)
      ? [...upFrom(path.posix.dirname(folder)), folder]
      : [];
  const unsureFolders = [
    ...new Set(
      [...notes, ...pictures.filter(isUnsure)].flatMap((p) => {
        const folder = path.posix.dirname(p);
        return [...upFrom(folder), folder];
      }),
    ),
  ].sort();
  if (unsureFolders.length === 0) return {};
  // One that says itself who sees it goes by that.
  const unsureNotes = notes.filter((p) => rows.get(p)!.vaultAsks?.startsWith("folder:")).length;
  return { lostFolders: [...lost], unsureFolders, unsureNotes };
}

/** See `ImportLine.folderAbove`: the folder that decides for a note that was moved out of the DM's. */
function folderAboveOf(atlas: AtlasSide, row: StagingRow): string | undefined {
  if (!row.follows || row.renamedFrom === undefined) return undefined;
  let folder = path.posix.dirname(row.vaultRelPath!);
  if (chosenFor(atlas.vaultFolders, folder) !== undefined) return undefined;
  while (folder.includes("/") && chosenFor(atlas.vaultFolders, folder) === undefined) {
    folder = path.posix.dirname(folder);
  }
  return folder;
}

/** The pictures of each note for players that may be the DM's own. One in a `%%` part is no matter. */
async function unsurePicturesOf(
  { engine, port }: AtlasSide,
  { vaultRoot, candidateFolders }: SyncSource,
  rows: ReadonlyMap<string, StagingRow>,
): Promise<Map<string, UnsurePicture[]>> {
  const out = new Map<string, UnsurePicture[]>();
  for (const [noteRelPath, row] of rows) {
    if (row.parseError !== undefined || !mayReachPlayers(engine.v2, row)) continue;
    const body = stripDmBlocks(readNote(row.rawContent, noteRelPath).body).text;
    const found: UnsurePicture[] = [];
    for (const rawSrc of new Set(imageEmbeds(body))) {
      const picture = await port.unsurePicture({
        vaultRoot,
        candidateFolders,
        noteRelPath,
        rawSrc,
        had: row.hadPictures,
      });
      if (picture) found.push(picture);
    }
    if (found.length > 0) out.set(noteRelPath, found);
  }
  return out;
}

/**
 * What the synced notes of each world without choices remember of the vault's top folders, for the
 * panel to start with (R-118): for players when one was shown because of its folder, DM only when
 * one was hidden for it. So nothing is taken from players only because the DM once ticked fewer
 * folders. A note that says itself who sees it, or from before Sync kept that, tells neither.
 */
export async function syncedFolders(root: string): Promise<Record<string, SyncedFolders>> {
  const checked = checkSourceTexts(readSourceFiles(readEditorConfig(root).contentRoot));
  const worlds = checked.ok ? [...checked.set.worlds] : [];
  const out: [string, SyncedFolders][] = [];
  for (const [id, world] of worlds) {
    if (world.vaultFolders !== undefined) continue;
    const { port } = readAtlasSide(root, id);
    const top = new Map<string, SyncedFolders[string]>();
    for (const [p, entry] of Object.entries(await port.loadSyncMap(id))) {
      if (!p.includes("/")) continue;
      const folder = p.split("/")[0];
      if (entry.vaultAsks === "folder:player") top.set(folder, "players");
      else if (entry.vaultAsks === "folder:dm" && top.get(folder) !== "players")
        top.set(folder, "dm"); // prettier-ignore
      else if (!top.has(folder)) top.set(folder, "synced");
    }
    if (top.size > 0) out.push([id, Object.fromEntries(top)]);
  }
  return Object.fromEntries(out);
}

/**
 * The rule for the list of hidden names, which a publish goes by later. Choices that aren't saved
 * (`sees`, while the atlas is public) may hide more names, but show none: nothing would notice when
 * the DM takes them back.
 */
function namesRule(root: string, atlas: AtlasSide, rule: FolderRule, sees: unknown): FolderRule {
  if (sees === undefined || v2SyncAllowed(root)) return rule;
  const saved = atlas.world.vaultFolders;
  const before: FolderRule =
    saved === undefined
      ? (p) => (defaultVisibilityForVaultPath(p) === "player" ? "players" : "dm")
      : vaultFolderRule(saved);
  return stricterRule(rule, before);
}

/** What only the vault has for the DM, once the atlas has `coming` beside its own notes. */
const remover =
  (atlas: AtlasSide, dmNamesBeside: (notes: Note[]) => string[]) =>
  (coming: Note[]): TakeOut => {
    const notes = [...without(atlas.notes, coming), ...coming];
    const names = dmNamesBeside([...notes, ...atlas.excluded]);
    return names.length === 0
      ? (text) => ({ text, targets: [] })
      : takeOutNames(noteLinkContext(notes, atlas.excluded, names));
  };

/** The notes `coming` doesn't replace: one that gets a new id keeps its file. */
function without(notes: Note[], coming: Note[]): Note[] {
  const replaced = new Set(coming.flatMap((n) => [n.id, n.relPath]));
  return notes.filter((n) => !replaced.has(n.id) && !replaced.has(n.relPath));
}

/**
 * The row with the hash of the vault note as the atlas's copy has it. The hash
 * is kept in the copy: one of the whole text would let a taken out name be guessed.
 * `shown`: who may see the note, now or afterwards.
 */
async function cleanedRow(
  row: StagingRow,
  takeOut: TakeOut,
  shown: EntityVisibility[],
): Promise<StagingRow & { cleanText: string }> {
  if (!shown.some(isPlayerVisible)) {
    const vaultHash = await hashContent(row.rawContent);
    return { ...row, vaultHash, linksOut: undefined, cleanText: row.rawContent };
  }
  const { text, targets } = takeOut(row.rawContent);
  const vaultHash = await hashContent(text);
  return { ...row, vaultHash, linksOut: targets.length, cleanText: text };
}

/**
 * The folder holds a note this world was synced from. An empty or wrong folder doesn't, and
 * says nothing about the names in the real vault (R-73).
 */
async function isSeenBefore(
  { port, worldId, notes }: AtlasSide,
  vaultRoot: string,
  rows: readonly StagingRow[],
): Promise<boolean> {
  const paths = Object.keys(await port.loadSyncMap(worldId));
  if (paths.length > 0) {
    return paths.some((p) => fs.existsSync(path.join(vaultRoot, ...p.split("/"))));
  }
  // Synced on another computer before notes kept a record of it: only the ids are left.
  const synced = new Set(notes.filter((n) => hasVaultSourceMarker(n.atlas)).map((n) => n.id));
  return rows.some((r) => r.rowKind === "update" && synced.has(r.resolvedId));
}

/** The row with what the DM chose. An update keeps its file and who sees it. */
function withChoice(
  atlas: AtlasSide,
  row: StagingRow,
  { type, visibility, folder }: NoteChoice,
  ctx: ReturnType<typeof stagingContext>,
): StagingRow {
  const isNew = row.rowKind !== "update";
  const next = updateStagingRow(
    row,
    {
      included: row.included,
      inferredType: type?.trim() || undefined,
      resolvedVisibility: isNew ? chosenVisibility(visibility) : undefined,
    },
    ctx,
  );
  if (isNew && type?.trim()) {
    // The next sync must see that the DM chose it, not that the vault changed it.
    next.vaultType = row.inferredType;
    next.typeWasGuessed = false;
  }
  if (!isNew || !folder) return next;
  const file = path.posix.basename(next.targetPath);
  return updateStagingRow(
    next,
    { targetPath: toLogical(`${atlas.worldId}/${folder}/${file}`) },
    ctx,
  );
}

/** What the DM chose; nothing the atlas knows is dm. Undefined when they chose nothing. */
function chosenVisibility(visibility: string | undefined): EntityVisibility | undefined {
  if (visibility === undefined || isValidVisibility(visibility)) return visibility;
  return "dm";
}

/** The draft's text with the title the DM typed. */
function titled(d: NoteDraft): string {
  const title = d.title?.trim();
  if (!title) return d.text;
  try {
    return rewriteFrontmatter(d.text, { title });
  } catch {
    return d.text; // Unreadable frontmatter: the line says so.
  }
}

/** As at the last sync, and no secret of the vault's shows. It may still have moved. */
const isQuiet = (row: StagingRow) =>
  row.takesPlaceOf === undefined &&
  row.vaultState === "unchanged" &&
  row.needsReview?.reason !== "vault-more-secret" &&
  !row.follows &&
  // Its folder shows it now and the DM may have hidden it: that is asked, also with the same text.
  !(row.needsReview?.reason === "secrecy-increase" && row.vaultAsks === "folder:player");

const shown = (visibility: string | undefined) =>
  visibility !== undefined && isPlayerVisible(visibility as EntityVisibility);

/** Per-campaign visibility, a picture or a place it belongs to, kept in world.yaml. */
const hasSettings = (world: WorldFileV2, id: string) =>
  world.notes !== undefined && Object.hasOwn(world.notes, id);

/** Those settings were made for another visibility than the note gets: no player sees it then. */
const isStale = (world: WorldFileV2, id: string, visibility: string) =>
  hasSettings(world, id) && world.notes![id].basedOn !== visibility;

/** What the DM unticked. A damaged file stops the check: nothing may tick itself again unseen. */
function leftOutOf(root: string, world: string): ReadonlySet<string> {
  try {
    return readLeftOut(root, world);
  } catch (e) {
    if (e instanceof LeftOutUnreadableError) throw refuse(409, "LeftOut", e.message);
    throw e;
  }
}

/**
 * What remembers an unticked line. For a new note only its text counts: under another name or in
 * another folder it is still the one the DM left out. A line that takes a note from players is
 * another one than a line that changes its text.
 */
const markOf = (line: Omit<ImportLine, "stamp">, vaultText: string): string => {
  const does = losesPlayers(line) ? "hide" : line.what === "gone" ? "gone" : "text";
  return hashOf(
    JSON.stringify(line.what === "new" ? ["new", vaultText] : [does, line.id, vaultText]),
  );
};

/**
 * The atlas note a row would write, but for its pictures. Whether its own can
 * be copied is only known then, and a missing one is left out.
 */
async function writtenText(
  { port }: AtlasSide,
  row: StagingRow,
  takeOut: TakeOut,
): Promise<string> {
  const [change] = await buildImportChanges([{ ...row, included: true }], {
    readFile: existingFileReader(port),
    finish: (text) => cleanV2Note(takeOutForPlayers(takeOut)(text), () => true).text,
  });
  return change.content;
}

/** Why the note can't be read, and what to do when it is about the settings at its top. */
function whyUnreadable({ rawContent, filename }: StagingRow): string | null {
  const why = unreadableNote(readNote(rawContent, filename));
  try {
    parseFrontmatter(rawContent);
    return why;
  } catch {
    return `${why} The settings at the top need a line with --- before and after them, and a value with a colon or a quote mark in it goes between "double quotes".`;
  }
}

/** Links in a note for players that they get as "…", because the note there is hidden. */
function linksToHidden(note: Note, links: ProjectionContext): string[] {
  if (note.isSecret) return [];
  const found = findWikilinks(stripDmBlocks(note.body).text, links);
  return [
    ...new Set(
      found.flatMap(({ link }) =>
        link.resolvedId !== undefined && links.secretIds.has(link.resolvedId) ? [link.target] : [],
      ),
    ),
  ];
}

/**
 * Links players would read, the title's too, that lead to no note of the atlas
 * or the vault: `![[map.png]]` is none.
 */
function unknownLinks(
  text: string,
  file: string,
  links: ProjectionContext,
  open: ReadonlySet<string>,
): string[] {
  const isOpen = (target: string) =>
    open.has(looseNameKey(target.split("#")[0].split(/[\\/]/).pop() ?? ""));
  const isUnknown = (l: ResolvedLink) => l.broken && !isAttachment(l.target) && !isOpen(l.target);
  const inTitle = linksIn(readNote(text, file).title, links).filter(isUnknown);
  return [
    ...new Set([...inTitle.map((l) => l.target), ...takeOutLinks(text, links, isUnknown).targets]),
  ];
}

/**
 * A link in a title can't become "…" on its way in: the note's id and file name
 * come from the title. So one to a note players don't get holds the note (R-81).
 */
function titleProblem(note: Note, links: ProjectionContext): string | null {
  if (note.isSecret) return null;
  const bad = linksIn(note.title, links).find(
    (l) => l.resolvedId !== undefined && links.secretIds.has(l.resolvedId),
  );
  return bad
    ? `Its title links to "${bad.target}", a note players don't get. Take that link and its words out of the title.`
    : null;
}

/** A tie for players to a note they don't get stops a publish (exit 5). */
function tieProblem(note: Note, links: ProjectionContext): string | null {
  const ties: unknown = note.atlas.relationships;
  if (note.isSecret || !Array.isArray(ties)) return null;
  const bad = ties.find(
    (t: { entity?: unknown; visibility?: unknown } | null) =>
      typeof t?.entity === "string" &&
      isValidVisibility(t.visibility) &&
      isPlayerVisible(t.visibility) &&
      !links.entityVisibility.has(t.entity.trim()),
  ) as { entity: string } | undefined;
  return bad
    ? `Players see its tie to "${bad.entity}", a note they don't get. Make the tie DM only.`
    : null;
}

async function finishPlan(
  atlas: AtlasSide,
  source: SyncSource | null,
  rows: Map<string, StagingRow>,
  gone: Map<string, GoneNote>,
  /** The names only the vault's DM notes have, given every note the atlas would have. */
  dmNamesBeside: (notes: Note[]) => string[],
  /** The names of the vault's other notes. */
  openNames: readonly string[] = [],
  /** Some note in the vault couldn't be read: a gone one may be there under another name. */
  someUnread = false,
  unsurePictures: ReadonlyMap<string, UnsurePicture[]> = new Map(),
  isPrivate = false,
): Promise<Planned> {
  const { files, engine, worldId } = atlas;
  const taken = new Set(files.map((f) => f.contentPath.toLowerCase()));
  const byPath = new Map(files.map((f) => [f.contentPath, f]));
  const lines: ImportLine[] = [];
  let unchanged = 0;
  const texts = new Map<string, string>();
  const takeOutBeside = remover(atlas, dmNamesBeside);
  const takeOut = takeOutBeside([]);
  for (const [key, row] of rows) {
    const can = row.parseError === undefined && !!row.resolvedId && row.pathAllowed;
    if (!isQuiet(row) && can && row.needsReview?.reason !== "id-in-other-world") {
      texts.set(key, await writtenText(atlas, row, takeOut));
    }
  }
  const syncMap = source ? await atlas.port.loadSyncMap(worldId) : {};
  /** The rows that take only the players away, and why no more than that. */
  const hideRows = new Map(
    [...rows].flatMap(([key, row]) => {
      const why = whyHideOnly(row, texts.get(key), engine.v2!.folderRule);
      return why ? [[key, why] as const] : [];
    }),
  );
  const notRead = source ? hiddenByFolder(atlas, syncMap, rows) : [];
  // Links are read as if what is ticked by itself came in; a held note stays as it is.
  const losing = new Set([
    ...[...hideRows.keys()].filter((k) => rows.get(k)!.hidesAgain).map((k) => rows.get(k)!.resolvedId), // prettier-ignore
    ...notRead.filter((h) => h.sure).map((h) => h.note.id),
  ]);
  const incoming = [
    ...[...texts].flatMap(([key, text]) => {
      const row = rows.get(key)!;
      return row.included ? [readNote(text, fromLogical(row.targetPath))] : [];
    }),
    ...atlas.notes
      .filter((n) => losing.has(n.id))
      .map((n): Note => ({ ...n, visibility: "dm", isSecret: true })),
  ];
  const notes = [...without(atlas.notes, incoming), ...incoming];
  const links = noteLinkContext(
    notes,
    atlas.excluded,
    dmNamesBeside([...notes, ...atlas.excluded]),
  );

  const open = new Set(openNames.map(looseNameKey));
  /** See `ImportLine.lostNames`. */
  const newUnknownLinks = (row: StagingRow, text: string, file: string): string[] => {
    const now = byPath.get(file)?.raw;
    if (row.rowKind !== "update" || !now || !linksOutOf(readNote(now, file).atlas)) return [];
    const had = new Set(unknownLinks(now, file, links, open).map(looseNameKey));
    return unknownLinks(text, file, links, open).filter((t) => !had.has(looseNameKey(t)));
  };
  const hides: Planned["hides"] = new Map();
  for (const [key, row] of rows) {
    const quiet = isQuiet(row);
    const hideOnly = hideRows.get(key);
    if (hideOnly) {
      const now = byPath.get(fromLogical(row.targetPath));
      if (!now) continue;
      const vaultRelPath = row.vaultRelPath!;
      hides.set(key, { path: now.contentPath, vaultRelPath, asks: asksToHide(row) });
      const body = readNote(now.raw, now.contentPath).body;
      const line: Omit<ImportLine, "stamp"> = {
        key,
        what: row.renamedFrom === undefined ? "update" : "rename",
        title: row.title || row.resolvedId,
        id: row.resolvedId,
        type: engine.entityMeta!.get(row.resolvedId)!.type,
        path: now.contentPath,
        from: vaultRelPath,
        renamedFrom: row.renamedFrom,
        hold: "vault-more-secret",
        hideOnly,
        localEdits: row.localEdits,
        visibility: "dm",
        was: engine.entityMeta!.get(row.resolvedId)!.visibility,
        stale: isStale(atlas.world, row.resolvedId, "dm"),
        canTick: true,
        ticked: row.hidesAgain === true,
      };
      line.mark = markOf(line, hashOf(row.rawContent));
      lines.push({
        ...stamped(line, hashOf(row.rawContent), now.raw),
        text: { now: body, after: body },
      });
      continue;
    }
    if (quiet && row.renamedFrom === undefined) {
      unchanged++;
      continue;
    }
    const file = fromLogical(row.targetPath);
    const isNew = row.rowKind !== "update";
    let hold: HoldReason | undefined = row.needsReview?.reason;
    let canTick = hold !== "id-in-other-world";
    const block = (why: HoldReason) => {
      hold = why;
      canTick = false;
    };
    if (row.parseError !== undefined) block("unreadable");
    else if (!row.resolvedId) block("no-name");
    else if (!row.pathAllowed) block("bad-folder");
    else if (isNew && canTick) {
      // Two notes with one id are held by the engine; this is about two ids and one file.
      if (row.rowKind === "path-collision" || taken.has(file.toLowerCase())) block("name-taken");
      else if (hold !== "same-id") taken.add(file.toLowerCase());
    }
    // A rename with nothing else in it: only the sync map changes, so there is nothing to hold.
    const onlyMoved = quiet && canTick;
    if (onlyMoved) hold = undefined;
    const text = onlyMoved ? undefined : texts.get(key);
    const note = text === undefined ? undefined : readNote(text, file);
    const problem =
      canTick && note
        ? (noteProblem(text!, file) ?? titleProblem(note, links) ?? tieProblem(note, links))
        : null;
    if (problem) block("wont-build");
    const unreadable = row.parseError === undefined ? null : whyUnreadable(row);
    // A paste that is DM only comes in, with a warning: the DM may show it later.
    const isPaste = row.vaultRelPath === undefined;
    const dmMarks = note ? unknownDmMarks({ ...note, isSecret: note.isSecret && !isPaste }) : [];
    if (dmMarks.length > 0 && !(isPaste && row.resolvedVisibility === "dm")) hold ??= "dm-mark";
    const pictures = note && unsurePictures.get(key);
    if (pictures) hold ??= "picture-unsure";
    const takenOut = note && !note.isSecret ? takeOut(row.rawContent).targets : [];
    const hiddenLinks = note ? [...new Set([...takenOut, ...linksToHidden(note, links)])] : [];
    const lostNames = note && !note.isSecret ? newUnknownLinks(row, text!, file) : [];
    if (lostNames.length > 0) hold ??= "names-missing";
    const was = isNew ? undefined : engine.entityMeta?.get(row.resolvedId)?.visibility;
    const now = isNew ? undefined : byPath.get(file)?.raw;
    const wasType = isNew ? undefined : engine.entityMeta?.get(row.resolvedId)?.type;
    const noteNow = now === undefined ? undefined : readNote(now, file);
    const hiddenIn = (n: Note) => hiddenFromPlayers(n, atlas.world.hiddenParts, !isPrivate);
    const shownText = note && {
      ...(noteNow && { now: noteNow.body, hiddenNow: hiddenIn(noteNow) }),
      after: note.body,
      hidden: hiddenIn(note),
    };
    lines.push({
      ...stamped(
        withMark(source, row.rawContent, {
          key,
          what: row.renamedFrom !== undefined ? "rename" : isNew ? "new" : "update",
          title: row.title,
          id: row.resolvedId,
          // Without a new text its kind stays as it is.
          type: (onlyMoved && wasType) || row.inferredType,
          ...(wasType && note?.type && note.type !== wasType && { type: note.type, wasType }),
          typeGuessed: (isNew && row.typeWasGuessed) || undefined,
          path: file,
          from: row.vaultRelPath,
          renamedFrom: row.renamedFrom,
          keepsId: onlyMoved ? undefined : row.keepsId,
          hold,
          otherWorld: row.needsReview?.otherWorld,
          takesPlaceOf: row.takesPlaceOf,
          localEdits: row.localEdits,
          visibility: row.resolvedVisibility,
          was,
          stale: !onlyMoved && isStale(atlas.world, row.resolvedId, row.resolvedVisibility),
          problem: problem ?? unreadable ?? undefined,
          hiddenLinks: hiddenLinks.length > 0 ? hiddenLinks : undefined,
          lostNames: lostNames.length > 0 ? lostNames : undefined,
          dmMarks: dmMarks.length > 0 ? dmMarks : undefined,
          unsurePictures: pictures,
          pictureChanged: row.pictureChanged,
          staysHidden: row.staysHidden,
          folderAbove: folderAboveOf(atlas, row),
          warning: row.parseError ?? row.frontmatterWarning,
          canTick,
          // A note the vault now hides is ticked: the row says so (`hidesAgain`).
          ticked:
            canTick &&
            (hold === undefined || hold === "vault-more-secret") &&
            (onlyMoved || row.included),
        }),
        hashOf(row.rawContent),
        byPath.get(file)?.raw,
      ),
      ...(shownText && { text: shownText }),
    });
  }

  const unreadNow = source
    ? countNotRead(atlas, syncMap, rows, new Set(notRead.map((h) => h.note.id)), source)
    : undefined;

  for (const { note, path: vaultRelPath, sure } of notRead) {
    const file = byPath.get(note.relPath)!;
    const key = `hide:${vaultRelPath}`;
    hides.set(key, { path: file.contentPath, vaultRelPath, asks: "folder:dm" });
    const line: Omit<ImportLine, "stamp"> = {
      key,
      what: "update",
      title: note.title,
      id: note.id,
      type: note.type ?? "note",
      path: file.contentPath,
      from: vaultRelPath,
      hold: "vault-more-secret",
      hideOnly: "not-read",
      visibility: "dm",
      was: visibilityOf(note),
      stale: isStale(atlas.world, note.id, "dm"),
      canTick: true,
      ticked: sure,
    };
    line.mark = markOf(line, syncMap[vaultRelPath].approvedHash ?? "");
    lines.push(stamped(line, "not-read", file.raw));
  }

  // The vault took it away, so the atlas does too (R-118). Many at once may be a vault that
  // has not finished downloading: then nothing is ticked, and the DM looks.
  const known = gone.size + [...rows.values()].filter((r) => r.rowKind === "update").length;
  const manyGone = gone.size >= 3 && gone.size * 4 > known;
  // It may be there under a new name. That costs nothing but its places on the maps.
  const maybeRenamed =
    someUnread ||
    [...rows.values()].some((r) => r.parseError !== undefined || r.rowKind !== "update");
  const syncedHere = gone.size > 0 ? await atlas.port.storedSyncMap() : {};
  for (const [key, g] of gone) {
    const file = byPath.get(fromLogical(g.path));
    if (!file) continue;
    const note = readNote(file.raw, file.relPath);
    const uses = usesOf(atlas.world, g.id);
    const edited = hasLocalEdits(syncMap, g.vaultRelPath, await hashContent(file.raw));
    // Its settings in world.yaml would be left behind, and the build refuses those (exit 11).
    const settings = hasSettings(atlas.world, g.id);
    const was = visibilityOf(note);
    // What was done here stays: such a note only loses its players.
    const hideOnly = !shown(was)
      ? undefined
      : settings
        ? "settings"
        : edited
          ? "edited"
          : undefined;
    if (hideOnly) {
      hides.set(key, { path: file.contentPath, vaultRelPath: g.vaultRelPath, asks: "folder:dm" });
    }
    const canTick = !settings || shown(was);
    const goneWhy = manyGone
      ? "many"
      : maybeRenamed && uses > 0
        ? "renamed"
        : !Object.hasOwn(syncedHere, g.vaultRelPath)
          ? "other-computer"
          : settings
            ? "settings"
            : edited && !hideOnly
              ? "edited"
              : undefined;
    lines.push(
      stamped(
        withMark(source, syncMap[g.vaultRelPath]?.approvedHash ?? "", {
          key,
          what: "gone",
          title: note.title,
          id: g.id,
          type: note.type ?? "note",
          path: file.contentPath,
          from: g.vaultRelPath,
          visibility: hideOnly ? "dm" : was,
          was,
          uses,
          goneWhy: canTick ? goneWhy : "settings",
          hideOnly,
          canTick,
          ticked: canTick && goneWhy === undefined,
        }),
        "gone",
        file.raw,
      ),
    );
  }
  const going = new Set(lines.filter((l) => l.ticked && losesPlayers(l)).map((l) => l.id));
  for (const line of lines.filter(losesPlayers)) {
    const stops = pointsAt(atlas.world, notes, line.id, going);
    if (stops.length > 0) line.stopsPublish = stops;
  }
  const saysHidden = await sayHiddenNames(
    atlas,
    lines,
    texts,
    notes,
    gone,
    dmNamesBeside,
    isPrivate,
    source ? syncMap : undefined,
  );
  const { folders, defaultFolder } = engine.importConfig;
  const choices = new Set([...Object.values(folders), defaultFolder, ...engine.v2!.folders]);
  return {
    check: {
      lines,
      unchanged,
      folders: [...choices].sort(),
      ...(unreadNow && { notRead: unreadNow }),
      ...(saysHidden && { saysHidden }),
    },
    atlas: { ...atlas, worldId },
    source,
    rows,
    gone,
    hides,
    takeOutBeside,
    seenBefore: false,
  };
}

/**
 * Puts on each line the hidden names that players would read in its text (`namesSaidToPlayers`), in
 * the atlas as what is ticked by itself would leave it. `notes`: that one, but for what is archived.
 * For a Sync (`syncMap`), gives back the notes without a text in the list that say a name which the
 * atlas doesn't hide yet: see `ImportCheck.saysHidden`.
 */
async function sayHiddenNames(
  atlas: AtlasSide,
  lines: ImportLine[],
  texts: ReadonlyMap<string, string>,
  notes: readonly Note[],
  gone: ReadonlyMap<string, GoneNote>,
  dmNamesBeside: (notes: Note[]) => string[],
  isPrivate: boolean,
  syncMap: SyncMap | undefined,
): Promise<ImportCheck["saysHidden"]> {
  const inWorld = (note: Note) => ({ world: worldOf(note.relPath), file: note.relPath, note });
  const said = new Map(
    lines.flatMap((l) => {
      const text = l.canTick && !l.hideOnly ? texts.get(l.key) : undefined;
      const note = text === undefined ? undefined : readNote(text, l.path);
      return note && !note.isSecret ? [[l, note] as const] : [];
    }),
  );
  const listed = new Set(
    lines.flatMap((l) => (l.what === "gone" || texts.has(l.key) ? [l.path] : [])),
  );
  const others = syncMap ? notes.filter((n) => !n.isSecret && !listed.has(n.relPath)) : [];
  if (said.size === 0 && others.length === 0) return;
  const { contentRoot } = atlas.cfg;
  const going = new Set(
    lines.flatMap((l) => (l.ticked && !l.hideOnly && gone.has(l.key) ? [l.path] : [])),
  );
  const excluded = [
    ...atlas.excluded,
    ...notes
      .filter((n) => going.has(n.relPath))
      .map((n) => ({ ...n, relPath: archivePath(n.relPath, atlas.files) })),
  ];
  const then = notes.filter((n) => !going.has(n.relPath));
  const { worlds, campaigns } = atlas.set;
  const after = {
    model: { worlds: [...worlds.values()], campaigns: [...campaigns.values()] },
    notes: then.map(inWorld),
    excluded,
    isArchived: archivedOnly(contentRoot, contentRoot, atlas.cfg),
    dmNames: dmNamesBeside([...then, ...excluded]),
    isPublic: !isPrivate,
  };
  const unlisted = others.filter((n) => !going.has(n.relPath));
  const names = namesSaidToPlayers(after, [...said.values(), ...unlisted].map(inWorld));
  for (const [line, note] of said) {
    const found = names.get(note);
    if (found) line.hiddenNames = found;
  }
  const saying = unlisted.filter((n) => names.has(n));
  if (!syncMap || saying.length === 0) return;
  // What the atlas hides as it is now was so before this Sync.
  const before = namesSaidToPlayers(
    {
      ...after,
      notes: atlas.notes.map(inWorld),
      excluded: atlas.excluded,
      dmNames: [],
    },
    saying.map(inWorld),
  );
  const out: NonNullable<ImportCheck["saysHidden"]> = [];
  for (const note of saying) {
    const added = names.get(note)!.filter((n) => !before.get(note)?.includes(n));
    if (added.length === 0) continue;
    // From the vault and not changed here since: it is changed in Obsidian.
    const from = Object.entries(syncMap).find(
      ([, e]) => e.id === note.id && worldOf(note.relPath) === atlas.worldId,
    )?.[0];
    const raw = atlas.files.find((f) => f.contentPath === note.relPath)!.raw;
    const here = from === undefined || hasLocalEdits(syncMap, from, await hashContent(raw));
    out.push({ title: note.title, names: added, ...(here && { here }) });
  }
  return out.length > 0 ? out.sort((a, b) => a.title.localeCompare(b.title)) : undefined;
}

/** The line, and for a Sync what remembers that the DM unticked it. */
const withMark = (
  source: SyncSource | null,
  vaultText: string,
  line: Omit<ImportLine, "stamp">,
): Omit<ImportLine, "stamp"> =>
  source ? { ...line, mark: markOf(line, hashOf(vaultText)) } : line;

/**
 * Why a note the vault now hides only loses its players here: it was edited in the atlas, or the
 * vault's text can't come in. Undefined when its text comes in as usual. A note that can't be read
 * in a folder for players isn't one the vault hides: a stray quote mark says nothing.
 */
function whyHideOnly(
  row: StagingRow,
  text: string | undefined,
  rule: FolderRule,
): ImportLine["hideOnly"] {
  if (row.needsReview?.reason !== "vault-more-secret" || row.baseType === undefined)
    return undefined;
  if (row.parseError !== undefined) {
    return rule(row.vaultRelPath!) === "players" ? undefined : "unreadable";
  }
  if (row.localEdits) return "edited";
  const comesIn =
    row.pathAllowed && (text === undefined || !noteProblem(text, fromLogical(row.targetPath)));
  return comesIn ? undefined : "unreadable";
}

const asksToHide = (row: StagingRow) =>
  row.parseError === undefined ? row.vaultAsks! : "folder:dm";

/**
 * The notes players have from a folder that is on "Don't read" now. `sure`: the vault showed the
 * note at the last sync. One the DM showed here, against the vault, keeps its players.
 */
function hiddenByFolder(
  { engine, notes, world, worldId }: AtlasSide,
  syncMap: SyncMap,
  rows: ReadonlyMap<string, StagingRow>,
): { note: Note; path: string; sure: boolean }[] {
  // Another note with its name isn't it.
  const read = new Set(
    [...rows.values()].flatMap((r) => (r.takesPlaceOf === undefined ? [r.resolvedId] : [])),
  );
  return Object.entries(syncMap).flatMap(([p, { id, vaultAsks }]) => {
    if (engine.v2!.folderRule(p) !== "skip" || read.has(id)) return [];
    const note = notes.find((n) => n.id === id && worldOf(n.relPath) === worldId);
    if (!note || !shown(visibilityOf(note))) return [];
    const asked = vaultAsks === undefined ? undefined : shown(askedVisibility(vaultAsks));
    return asked === false ? [] : [{ note, path: p, sure: asked === true }];
  });
}

/** See `ImportCheck.notRead`. `listed`: the ids with a line that takes them from players. */
function countNotRead(
  { notes, vaultFolders, worldId }: AtlasSide,
  syncMap: SyncMap,
  rows: ReadonlyMap<string, StagingRow>,
  listed: ReadonlySet<string>,
  { isThere }: SyncSource,
): ImportCheck["notRead"] {
  const read = new Set(
    [...rows.values()].flatMap((r) => (r.takesPlaceOf === undefined ? [r.resolvedId] : [])),
  );
  const folders = new Set<string>();
  const found = new Map<string, Note>();
  for (const [p, { id }] of Object.entries(syncMap)) {
    let folder = path.posix.dirname(p);
    while (folder !== "." && chosenFor(vaultFolders, folder) === undefined) {
      folder = path.posix.dirname(folder);
    }
    if (folder === "." || chosenFor(vaultFolders, folder) !== "skip") continue;
    const note = notes.find((n) => n.id === id && worldOf(n.relPath) === worldId);
    // One that is gone has a line of its own.
    if (!note || read.has(id) || !isThere?.(p)) continue;
    folders.add(folder);
    found.set(id, note);
  }
  if (found.size === 0) return undefined;
  const kept = [...found].filter(([id, n]) => !listed.has(id) && shown(visibilityOf(n)));
  return {
    folders: [...folders].sort(),
    count: found.size,
    listed: [...found.keys()].filter((id) => listed.has(id)).length,
    kept: kept.length,
  };
}

/** Some campaign's players may see it. */
const shownToSome = (v: VisibilityValue | undefined) =>
  typeof v === "object" && v !== null ? Object.values(v).some(shown) : shown(v);

/**
 * What players see that points at a note they don't get: ties, areas and route stops. The build
 * refuses each (exit 5, 6 and 7), so the DM hears it before the Sync, and what to do. `going`: the
 * notes that leave together with it.
 */
function pointsAt(
  world: WorldFileV2,
  notes: readonly Note[],
  id: string,
  going: ReadonlySet<string>,
): string[] {
  const ties = notes.filter((n) => {
    const list: unknown = n.atlas.relationships;
    if (n.isSecret || n.id === id || going.has(n.id) || !Array.isArray(list)) return false;
    return list.some(
      (t: { entity?: unknown; visibility?: unknown } | null) =>
        typeof t?.entity === "string" &&
        t.entity.trim() === id &&
        typeof t.visibility === "string" &&
        shown(t.visibility),
    );
  });
  const maps = world.maps.filter((m) => shownToSome(m.visibility));
  return [
    ...ties.map(
      (n) => `The note "${n.title}" has a tie to it. Make that tie DM only, or delete it.`,
    ),
    ...maps.flatMap((m) => [
      ...(m.regions ?? [])
        .filter((r) => r.entityId === id && shownToSome(r.visibility))
        .map((r) => `The area "${r.name}" on ${m.name} opens it. Give the area another note, or make it DM only.`), // prettier-ignore
      ...(m.routes ?? [])
        .filter((r) => shownToSome(r.visibility))
        .filter((r) => r.waypoints.some((w) => "entityId" in w && w.entityId === id))
        .map((r) => `The route "${r.name}" on ${m.name} stops at it. Take that stop out, or make the route DM only.`), // prettier-ignore
    ]),
  ];
}

function stamped(line: Omit<ImportLine, "stamp">, from: string, atlasText?: string): ImportLine {
  const parts = [line, from, atlasText === undefined ? null : hashOf(atlasText)];
  return { ...line, stamp: hashOf(JSON.stringify(parts)) };
}

/** How many pins, regions and route stops of a world name a note. */
export function usesOf(world: WorldFileV2, id: string): number {
  let n = 0;
  for (const m of world.maps) {
    n += (m.pins ?? []).filter((p) => p.note === id).length;
    n += (m.regions ?? []).filter((r) => r.entityId === id).length;
    for (const r of m.routes ?? []) {
      n += r.waypoints.filter((w) => "entityId" in w && w.entityId === id).length;
    }
  }
  return n;
}

export interface ImportWrites {
  notes: { path: string; before: string | null; after: string | null }[];
  images: StagedImport["images"];
  /** The world's sync-map entries that change; null means no entry. */
  syncMap: Record<string, { before: SyncMap[string] | null; after: SyncMap[string] | null }>;
  picked: ImportLine[];
  vaultNames?: VaultLook["found"];
  /** `VaultLook.why`. */
  why: OldNamesWhy | null;
  /** The folder choices `vaultNames` was made with. */
  vaultChoices?: unknown;
  skippedImages: number;
  leftOut: LeftOutPicture[];
  stale: { id: string; title: string }[];
}

/** The writes for the picked lines. Plans again: a line that isn't as the DM saw it is refused. */
export async function planWrites(
  root: string,
  req: ImportRequest,
  picks: ImportPick[],
): Promise<ImportWrites> {
  const planned = await planImport(root, req);
  const { check, atlas, source, rows, gone, hides, vaultNames, takeOutBeside } = planned;
  const { port, engine, cfg } = atlas;
  const byKey = new Map(check.lines.map((l) => [l.key, l]));
  const picked = [...new Map(picks.map((p) => [p.key, p])).values()].map((p) => {
    const line = byKey.get(p.key);
    if (!line || !line.canTick || line.stamp !== p.stamp) {
      throw refuse(
        409,
        "Changed",
        `Nothing was saved: "${line?.title ?? p.key}" changed since the list was made. Check again.`,
      );
    }
    return line;
  });
  if (picked.length === 0) throw refuse(400, "InvalidBody", "No notes are ticked.");

  const before = await port.loadSyncMap(engine.worldId);
  let map = before;
  const moves = new Map<string, string>();
  const write: StagingRow[] = [];
  const old = new Map(atlas.files.map((f) => [f.contentPath, f.raw]));
  const hidden = new Map<string, string>();
  for (const line of picked) {
    const hide = hides.get(line.key);
    if (hide) {
      if (line.renamedFrom) map = moveSyncEntry(map, line.renamedFrom, hide.vaultRelPath);
      const now = old.get(hide.path)!;
      const text = await withVisibilityOnly(now, "dm", hide.asks);
      const entry = map[hide.vaultRelPath];
      const wasEdited = hasLocalEdits(map, hide.vaultRelPath, await hashContent(now));
      map = {
        ...map,
        [hide.vaultRelPath]: {
          ...entry,
          vaultAsks: hide.asks,
          gave: "dm",
          // Edited before, edited still: the next sync must not write over it.
          ...(!wasEdited && { syncedFileHash: await hashContent(text) }),
        },
      };
      hidden.set(hide.path, text);
      continue;
    }
    if (line.what === "gone") {
      const { [gone.get(line.key)!.vaultRelPath]: _gone, ...rest } = map;
      map = rest;
      moves.set(line.path, archivePath(line.path, atlas.files));
      continue;
    }
    const row = rows.get(line.key)!;
    if (row.renamedFrom !== undefined) map = moveSyncEntry(map, row.renamedFrom, row.vaultRelPath!);
    if (row.vaultState !== "unchanged" || line.hold !== undefined || row.follows) {
      write.push({ ...row, included: true });
    }
  }
  const twice = write.find((r) => hidden.has(fromLogical(r.targetPath)));
  if (twice) {
    throw refuse(
      400,
      "InvalidBody",
      `Nothing was saved: two ticked lines change "${twice.title}". Untick one of them.`,
    );
  }
  // A DM note that comes in now has its name in the atlas: links to it can stay.
  const takeOutNow = takeOutBeside([]);
  const coming = await Promise.all(
    write.map(async (r) =>
      readNote(await writtenText(atlas, r, takeOutNow), fromLogical(r.targetPath)),
    ),
  );
  const takeOut = takeOutBeside(coming);
  const cleaned = await Promise.all(
    write.map((r) =>
      r.vaultRelPath === undefined
        ? r
        : cleanedRow(r, takeOut, [r.resolvedVisibility as EntityVisibility]),
    ),
  );
  // Also the notes that aren't written now: an embed of one is no file (R-106).
  const otherNotes = [
    ...[...rows.values()].map((r) => ({ title: r.title, file: r.vaultRelPath })),
    ...atlas.notes.map(({ title, atlas: { vaultName } }) => ({
      title,
      file: typeof vaultName === "string" ? vaultName : undefined,
    })),
  ];
  const v2 = { ...engine.v2!, takeOut: takeOutForPlayers(takeOut), otherNotes };
  try {
    if (source) {
      await port.checkSyncMapWritable(engine.worldId).catch((e: unknown) => {
        throw new SyncMapNotWritableError(e);
      });
    }
    if (map !== before) await port.saveSyncMap(engine.worldId, map);
    const { skippedImages, leftOut } =
      write.length > 0
        ? await commitSync(port, { ...engine, v2 }, cleaned, source)
        : { skippedImages: 0, leftOut: [] };

    const notes: ImportWrites["notes"] = [...port.staged.notes].map(([p, after]) => ({
      path: p,
      before: old.get(p) ?? null,
      after,
    }));
    for (const [from, to] of moves) {
      notes.push({ path: from, before: old.get(from)!, after: null });
      notes.push({ path: to, before: null, after: old.get(from)! });
    }
    for (const [p, after] of hidden) notes.push({ path: p, before: old.get(p)!, after });
    checkResult(
      cfg,
      atlas.files,
      notes,
      new Map(write.map((r) => [fromLogical(r.targetPath), r])),
      new Set(hidden.keys()),
    );
    return {
      notes,
      images: port.staged.images,
      syncMap: changedEntries(await port.storedSyncMap(), port.staged.syncMap ?? before),
      picked,
      vaultNames,
      why: planned.look?.why ?? null,
      vaultChoices: atlas.world.vaultFolders,
      skippedImages,
      leftOut,
      stale: picked.filter((l) => l.stale).map(({ id, title }) => ({ id, title })),
    };
  } catch (e) {
    if (e instanceof ConflictError) {
      throw refuse(
        409,
        "Changed",
        `Nothing was saved: ${fromLogical(e.failedPath)} changed. Check again.`,
      );
    }
    if (e instanceof ImportCommitError) {
      throw refuse(422, "Invalid", `Nothing was saved. ${e.message.replaceAll("content/", "")}`);
    }
    if (e instanceof SyncMapNotWritableError) throw refuse(409, "SyncMap", e.message);
    throw e;
  }
}

/** `<world>/npcs/x.md` to `<world>/archive/npcs/x.md`, which the build never reads. */
function archivePath(file: string, files: ContentFile[]): string {
  const taken = new Set(files.map((f) => f.contentPath.toLowerCase()));
  const [world, ...rest] = file.split("/");
  const stem = [world, "archive", ...rest].join("/").replace(/\.md$/i, "");
  let to = `${stem}.md`;
  for (let n = 2; taken.has(to.toLowerCase()); n++) to = `${stem}-${n}.md`;
  return to;
}

function changedEntries(before: SyncMap, after: SyncMap): ImportWrites["syncMap"] {
  const out: ImportWrites["syncMap"] = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const pair = { before: before[key] ?? null, after: after[key] ?? null };
    if (JSON.stringify(pair.before) !== JSON.stringify(pair.after)) out[key] = pair;
  }
  return out;
}

/**
 * The content folder as it would be, read the way the build reads it: every
 * written note is found, once, with the id the DM saw and never shown to more
 * people than the list said; no note places itself; an archived one is out.
 */
function checkResult(
  cfg: EditorConfig,
  files: ContentFile[],
  writes: ImportWrites["notes"],
  rows: ReadonlyMap<string, StagingRow>,
  /** The files that only lose their players. */
  hidden: ReadonlySet<string>,
): void {
  const next = new Map(files.map((f) => [f.contentPath, f]));
  for (const w of writes) {
    if (w.after === null) next.delete(w.path);
    else next.set(w.path, { contentPath: w.path, relPath: w.path, raw: w.after });
  }
  const { notes } = scan([...next.values()], cfg);
  const bad = (p: string, why: string) => refuse(422, "Invalid", `Nothing was saved: ${p} ${why}.`);
  for (const w of writes) {
    if (w.after === null) continue;
    const note = notes.find((n) => n.relPath === w.path);
    const row = rows.get(w.path);
    if (hidden.has(w.path)) {
      if (!note?.isSecret) throw bad(w.path, "would still be shown to players");
      continue;
    }
    if (!row) {
      if (note) throw bad(w.path, "would still be read, so the archive folder can't be used");
      continue;
    }
    if (!note) throw bad(w.path, "is in a folder the atlas doesn't read");
    if (note.id !== (row.newId ?? row.resolvedId)) throw bad(w.path, "would get another id");
    if (notes.filter((n) => n.id === note.id).length > 1) {
      throw bad(w.path, `has the id "${note.id}", which another note has too`);
    }
    if (!note.isSecret && !isPlayerVisible(row.resolvedVisibility as EntityVisibility)) {
      throw bad(w.path, "would be shown to players");
    }
    const problem = noteProblem(w.after, w.path);
    if (problem) throw bad(w.path, `would stop the publish. ${problem}`);
    if (["placements", "x", "y"].some((k) => note.atlas[k] !== undefined)) {
      throw bad(w.path, "still places itself on a map");
    }
  }
}
