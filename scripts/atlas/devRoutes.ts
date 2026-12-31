/**
 * The dev server's `/__atlas/*` paths, in one place.
 *
 * `scripts/vite-plugin-atlas-save.ts` builds its route table from these, and
 * `scripts/check-no-secrets.ts` turns them into editor-code fingerprints for
 * the player-bundle scan. This file holds plain strings only, so the scanner
 * can import it without pulling in the plugin (sharp, fs, the build).
 */

/** Every dev-only endpoint lives under this prefix and is loopback-only. */
export const DEV_API_PREFIX = "/__atlas/";

export const DEV_API_PATHS = {
  read: "/__atlas/read",
  vaultScan: "/__atlas/vault-scan",
  vaultFolders: "/__atlas/vault-folders",
  vaultImageCopy: "/__atlas/vault-image-copy",
  localEditorSettings: "/__atlas/local/editor-settings.json",
  localSyncMap: "/__atlas/local/sync-map.json",
  localSyncMapWorld: "/__atlas/local/sync-map/world",
  localWrite: "/__atlas/local-write",
  assetsImages: "/__atlas/assets/images",
  save: "/__atlas/save",
  cleanAsset: "/__atlas/clean-asset",
  publishPush: "/__atlas/publish-push",
  publishCheck: "/__atlas/publish-check",
} as const;

/** The new editor's routes (ADR-0005), one module each in `editor-routes/`. */
export const DEV_EDITOR_V2_PATHS = {
  source: "/__atlas/v2/source",
  notes: "/__atlas/v2/notes",
  /** GET one note's whole text. Notes are written through `write`. */
  note: "/__atlas/v2/note",
  /** GET the names of a world's pictures. */
  images: "/__atlas/v2/images",
  /** GET one map image, POST a new one. */
  image: "/__atlas/v2/image",
  imageTrash: "/__atlas/v2/image-trash",
  /** The live preview of a map blended into the sea (R-122): POST a recipe, get the picture. */
  blendPicture: "/__atlas/v2/blend/picture",
  /** The same for the sea's colour round the maps of one view. */
  blendSea: "/__atlas/v2/blend/sea",
  write: "/__atlas/v2/write",
  /** POST the first campaign's name: an empty content folder becomes an atlas. */
  start: "/__atlas/v2/start",
  /** Sync and Paste notes (R-65): GET what is possible, POST the ticked notes. */
  import: "/__atlas/v2/import",
  importCheck: "/__atlas/v2/import/check",
  importTicks: "/__atlas/v2/import/ticks",
  importUndo: "/__atlas/v2/import/undo",
  importRemoveVault: "/__atlas/v2/import/remove-vault",
  /** The player preview and Publish (E11, E12): each POST starts one job, `job` tells how it goes. */
  preview: "/__atlas/v2/preview",
  publishCheck: "/__atlas/v2/publish-check",
  publishPush: "/__atlas/v2/publish-push",
  /** GET the last finished publish check. */
  publishReport: "/__atlas/v2/publish-report",
  job: "/__atlas/v2/job",
  jobStop: "/__atlas/v2/job-stop",
  /** GET the names of a world's images and sounds. */
  files: "/__atlas/v2/files",
  /** GET one sound file. */
  audio: "/__atlas/v2/audio",
  /** GET a campaign's file as `main` holds it, and since when. */
  published: "/__atlas/v2/published",
  /** GET and POST a world's player keys, apart from the source files. */
  keys: "/__atlas/v2/keys",
  /** GET the names players may not read of notes the editor doesn't list. */
  hiddenNames: "/__atlas/v2/hidden-names",
  /** Earlier versions: GET the list, POST keeps the atlas as it is now. */
  history: "/__atlas/v2/history",
  /** GET what differs from one of them. */
  historyVersion: "/__atlas/v2/history/version",
  /** POST: the zip of `npm run atlas:backup`. */
  fullCopy: "/__atlas/v2/full-copy",
  /** POST what the DM has unsaved and gives up, to keep it as an earlier version. */
  historyAside: "/__atlas/v2/history/aside",
  /** Files that can't be read: GET which, and what can be put back; POST does it. */
  rescue: "/__atlas/v2/rescue",
  /** The table window (R-123): GET how it stands; each POST changes it and answers the same. */
  table: "/__atlas/v2/table",
  tableOpen: "/__atlas/v2/table/open",
  tableView: "/__atlas/v2/table/view",
  tableMode: "/__atlas/v2/table/mode",
  tableShow: "/__atlas/v2/table/show",
  tableClose: "/__atlas/v2/table/close",
  /** The page (client route, `__INCLUDE_EDITOR__` only). */
  page: "/atlas/edit-next",
} as const;

/** The error code of a content folder that holds nothing yet: the editor offers to start an atlas. */
export const NO_ATLAS_YET = "NoAtlasYet";
/** The same, where the editor worked on an atlas before: it was moved or lost. */
export const ATLAS_GONE = "AtlasGone";

/**
 * The shared canvas's dev harness (R-31): the page and the read-only server of
 * the v2 campaign stores it loads. Served by
 * `scripts/vite-plugin-campaign-stores.ts`, dev server only, and fingerprinted
 * like the routes above, so a player build that carries them fails the scan.
 */
export const DEV_CANVAS_PATHS = {
  /** GET: `{ campaigns: string[] }`, the v2 campaign list. */
  campaignStores: "/__atlas/campaign-stores",
  /** GET `<prefix><id>/<file>`: one file of `<outputDir>/<id>/atlas/`. */
  campaignStorePrefix: "/__atlas/campaign-store/",
  /** The harness page (client route, `__INCLUDE_EDITOR__` only). */
  canvasPage: "/__canvas",
} as const;
