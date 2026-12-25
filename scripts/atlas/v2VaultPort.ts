/**
 * Vault port for the new editor's Sync and Paste notes (R-65), on schema v2
 * content. It reads the vault and the content root and writes nothing: notes,
 * pictures and the sync map are collected in `staged`, and `importRuns.ts`
 * writes them all at once, with a way back.
 *
 * The engine names an atlas file `content/<world>/<folder>/<file>.md`; here
 * that is `<contentRoot>/<world>/<folder>/<file>.md`.
 */
import fs from "node:fs";
import path from "node:path";
import { suffixedName } from "../../src/atlas/assets/imageEncoding";
import { worldSyncMap, type SyncMap } from "../../src/atlas/import/syncMap";
import { withVaultRecords } from "../../src/atlas/import/vaultRecord";
import { ConflictError } from "../../src/atlas/save/localFsSave";
import { HostingPublicError } from "../../src/atlas/sync/hosting";
import { makeIgnore } from "../../src/atlas/import/ignoreRules";
import { vaultImageHits } from "../../src/atlas/import/resolveVaultImage";
import type { PictureFolder } from "../../src/atlas/import/vaultFolders";
import type { UnsurePicture } from "../../src/atlas/sync/importLine";
import {
  VaultScanError,
  type VaultImageCopyRequest,
  type VaultPort,
} from "../../src/atlas/sync/vaultPort";
import {
  findVaultImage,
  handleVaultScanRequest,
  indexVaultImages,
  readVaultImage,
} from "../vite-plugin-atlas-save";
import { hashOf, insideRoot } from "./editor-routes/contentRoot";
import { editorConfigFile } from "./liveContent";
import { readHosting, syncWritesAllowed } from "./hosting";
import { checkSyncMapWritable, readRepoSyncMapFile } from "./syncMapFile";

/** The pictures a v2 build takes from a note. */
const PICTURE = /\.(png|jpe?g|webp)$/i;
const MAX_NAMES = 99;

/** R-01 for v2: a vault may be written only when both configs say the repo is private. */
export function v2SyncAllowed(root: string): boolean {
  return (
    syncWritesAllowed(root) &&
    readHosting(root, path.join(root, editorConfigFile(root))) === "private"
  );
}

export interface StagedImport {
  /** Content-root path to text. */
  notes: Map<string, string>;
  /** Content-root path to bytes. */
  images: Map<string, Buffer>;
  /** The world's sync map, once it changed. */
  syncMap: SyncMap | null;
}

type PictureRequest = Omit<VaultImageCopyRequest, "entityId" | "index">;

type Picked =
  | { ok: true; relPath: string }
  | { ok: false; reason: "not-found" | "outside-candidates" | UnsurePicture["why"]; at: string[] };

export interface V2VaultPort extends VaultPort {
  staged: StagedImport;
  /** The world's sync map as this computer has it, without what the notes say themselves. */
  storedSyncMap(): Promise<SyncMap>;
  /** Notes the last scan left out: too large, or they can't be opened (R-106). */
  unread(): string[];
  /** Why a picture in a note for players may be the DM's own; null when it isn't, or can't come in anyway. */
  unsurePicture(req: PictureRequest): Promise<UnsurePicture | null>;
  /** Whether the world's `_atlas/images/` has this picture, staged ones too. */
  hasPicture(file: string): boolean;
}

/** `content/<rest>` as the engine names it, from the content root. */
export const fromLogical = (p: string) => p.replace(/^content\//, "");
export const toLogical = (p: string) => `content/${p}`;

export function createV2VaultPort(opts: {
  root: string;
  contentRoot: string;
  world: string;
  /** The world's notes, whose records know what another computer synced (R-73). */
  notes: readonly { id: string; text: string }[];
}): V2VaultPort {
  const { root, contentRoot, world, notes } = opts;
  const staged: StagedImport = { notes: new Map(), images: new Map(), syncMap: null };
  const imageDir = `${world}/_atlas/images`;
  const pictures = new Set(listFiles(insideRoot(contentRoot, imageDir)));
  let unread: string[] = [];
  let vaultImages: Promise<string[]> | undefined;
  let folderOf: (relPath: string) => PictureFolder = () => "players";
  // Obsidian itself doesn't see what is in a folder like `.trash`.
  const imagesOf = (vaultRoot: string) =>
    (vaultImages ??= indexVaultImages(path.resolve(vaultRoot)).then((all) =>
      all.filter((p) => !/(^|\/)\./.test(p)),
    ));

  /** The atlas's copy of a picture has another name, and may have another format: its bytes tell. */
  const isInAtlas = async (req: PictureRequest, relPath: string): Promise<boolean> => {
    const image = await readVaultImage({ ...req, rawSrc: relPath, entityId: "x", index: 0 }, [
      relPath,
    ]);
    return (
      image.ok &&
      req.had!.some(
        (file) =>
          pictures.has(file) &&
          readBytes(insideRoot(contentRoot, `${imageDir}/${file}`))?.equals(image.bytes),
      )
    );
  };

  /**
   * The picture an embed means. It is looked up in the whole vault and refused afterwards: a
   * picture that is left out must never make room for another one with its name (R-118).
   */
  const pick = async (req: PictureRequest): Promise<Picked> => {
    const hits = vaultImageHits(req.rawSrc, req.noteRelPath, await imagesOf(req.vaultRoot));
    if (hits.length === 0) return { ok: false, reason: "not-found", at: [] };
    // The one that is in the atlas's note already gives nothing away.
    if (hits.length > 1 || folderOf(hits[0]) === "unsure") {
      for (const relPath of req.had?.length ? hits : []) {
        if (folderOf(relPath) !== "skip" && (await isInAtlas(req, relPath))) {
          return { ok: true, relPath };
        }
      }
    }
    if (req.forPlayers && hits.length > 1 && hits.some((p) => folderOf(p) !== "players")) {
      return { ok: false, reason: "several", at: hits };
    }
    const mine = (p: string) => ["players", "dm"].includes(folderOf(p));
    // In a note for the DM alone any of them will do.
    const relPath = (req.forPlayers ? undefined : hits.find(mine)) ?? hits[0];
    if (mine(relPath)) return { ok: true, relPath };
    const reason = folderOf(relPath) === "unsure" ? "unsure" : "outside-candidates";
    return { ok: false, reason, at: [relPath] };
  };
  const storedSyncMap = async () => worldSyncMap(await readRepoSyncMapFile(root), world);

  const read = (rel: string): string | null => {
    const abs = insideRoot(contentRoot, rel);
    return fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
  };

  return {
    staged,
    storedSyncMap,
    unread: () => unread,
    hasPicture: (file) =>
      PICTURE.test(file) && (pictures.has(file) || staged.images.has(`${imageDir}/${file}`)),

    async scanVault(source) {
      const ignored = makeIgnore(source.ignoreGlobs);
      // What the DM skips is skipped for pictures too: a note may embed one from there.
      folderOf = (relPath) =>
        ignored(relPath) ? "skip" : (source.pictureFolder?.(relPath) ?? "players");
      const r = await handleVaultScanRequest(
        source.vaultRoot,
        source.ignoreGlobs,
        source.candidateFolders,
        source.skips,
      );
      if (r.ok === false) throw new VaultScanError(r.status, r.error);
      unread = r.unread;
      return r.files;
    },

    async copyVaultImage(req) {
      if (!v2SyncAllowed(root)) throw new HostingPublicError();
      const picked = await pick(req);
      if (picked.ok === false) return { ok: false, reason: picked.reason };
      const image = await readVaultImage({ ...req, rawSrc: picked.relPath }, [picked.relPath]);
      if (image.ok === false) return image;
      if (!PICTURE.test(image.name)) return { ok: false, reason: "unsupported" };
      // Never overwrite: the same bytes reuse the file, others take the next name.
      for (let n = 1; n <= MAX_NAMES; n++) {
        const file = suffixedName(image.name, n);
        const rel = `${imageDir}/${file}`;
        const taken = staged.images.get(rel) ?? readBytes(insideRoot(contentRoot, rel));
        if (taken === null) staged.images.set(rel, image.bytes);
        if (taken === null || taken.equals(image.bytes)) return { ok: true, target: file };
      }
      return { ok: false, reason: "write-failed" };
    },

    // Read as if for players: which picture a note for the DM has is no reason to write it again.
    async hashVaultImage(req) {
      const picked = await pick({ ...req, forPlayers: true });
      return picked.ok ? hashVaultImage(req, picked.relPath) : null;
    },

    async unsurePicture(req) {
      if (!PICTURE.test(req.rawSrc)) return null;
      const picked = await pick({ ...req, forPlayers: true });
      if (picked.ok || (picked.reason !== "several" && picked.reason !== "unsure")) return null;
      const forPlayers = picked.at.find((p) => folderOf(p) === "players");
      return {
        picture: req.rawSrc,
        why: picked.reason,
        at: picked.at,
        ...(forPlayers !== undefined && { forPlayers }),
      };
    },

    async readAtlasFile(p) {
      return read(fromLogical(p));
    },

    async writeAtlasFiles(changes, writeOpts) {
      if (writeOpts?.origin === "sync" && !v2SyncAllowed(root)) throw new HostingPublicError();
      for (const c of changes) {
        const now = read(fromLogical(c.path));
        if (c.baseHash === null && now !== null) throw new ConflictError("already-exists", c.path);
        if (c.baseHash !== null && now === null) throw new ConflictError("missing-base", c.path);
        if (c.baseHash !== null && now !== null && hashOf(now) !== c.baseHash) {
          throw new ConflictError("stale-base", c.path);
        }
      }
      for (const c of changes) staged.notes.set(fromLogical(c.path), c.content);
      return { saved: changes.length };
    },

    async loadSyncMap() {
      return staged.syncMap ?? withVaultRecords(await storedSyncMap(), notes);
    },

    // The world is known to exist: its world.yaml was read.
    checkSyncMapWritable: (worldId) => checkSyncMapWritable(root, worldId, [worldId]),

    async saveSyncMap(_worldId, map) {
      staged.syncMap = map;
    },

    // The import log (`importRuns.ts`) remembers when.
    async markSynced() {},
  };
}

function listFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.relative(dir, path.join(d.parentPath, d.name)).split(path.sep).join("/"));
}

/** Picture hashes by file, size and time: a check reads each one of them once. */
const hashes = new Map<string, { of: string; hash: string }>();

async function hashVaultImage(req: PictureRequest, relPath: string): Promise<string | null> {
  const found = await findVaultImage({ ...req, rawSrc: relPath }, [relPath]);
  if (found.ok === false || !PICTURE.test(found.relPath)) return null;
  const of = `${found.size} ${found.mtimeMs}`;
  const known = hashes.get(found.abs);
  if (known?.of === of) return known.hash;
  try {
    const hash = hashOf(await fs.promises.readFile(found.abs));
    hashes.set(found.abs, { of, hash });
    return hash;
  } catch {
    return null;
  }
}

function readBytes(abs: string): Buffer | null {
  return fs.existsSync(abs) ? fs.readFileSync(abs) : null;
}
