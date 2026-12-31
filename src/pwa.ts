/**
 * Service worker registration + offline cache controls.
 *
 * IMPORTANT: registration is gated to PRODUCTION builds AND skipped
 * inside iframes, where a SW causes stale content and navigation issues
 * that persist across reloads.
 *
 * Vite dev server (`npm run dev`) is also skipped — `import.meta.env.PROD`
 * is false during dev.
 */
import { Workbox } from "workbox-window";
import { mayReloadByItself, onlyTab, reloadForUpdate, watchOpening } from "@/autoUpdate";
import { logger } from "@/lib/logger";
import { normalizeAtlasAssetUrl } from "@/atlas/url";
import { PREVIEW_MARK } from "@/atlas/previewMark";
import { DISPLAY_FONT_CSS } from "@/lib/displayFont";
import {
  ATLAS_ASSETS_CACHE,
  ATLAS_DATA_CACHE,
  CONTENT_CACHES,
  FONT_CSS_CACHE,
  FONT_FILES_CACHE,
} from "@/pwaCacheNames";

let wb: Workbox | null = null;
let waitingWorker: ServiceWorker | null = null;
/** The player pressed Refresh here. */
let asked = false;
/** The new version already runs the worker, and this page is still the old one. */
let tookOver = false;
const updateListeners = new Set<() => void>();
const cacheStateListeners = new Set<() => void>();

function notifyCacheStateChange(): void {
  cacheStateListeners.forEach((fn) => fn());
  void refreshOfflineCoverage();
}

function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true; // cross-origin block → assume iframe
  }
}

/** The DM's preview of a site (`editor-publish/preview.ts`): it has no service worker to start. */
export const isPreview = () =>
  (performance.getEntriesByType?.("navigation") as PerformanceNavigationTiming[] | undefined)?.some(
    (page) => page.serverTiming?.some((t) => t.name === PREVIEW_MARK),
  ) === true;

export function shouldEnableServiceWorker(): boolean {
  if (!("serviceWorker" in navigator)) return false;
  if (!import.meta.env.PROD) return false; // dev mode
  if (isInIframe() || isPreview()) return false;
  return true;
}

/** `updateByItself`: a new version is taken without asking as the atlas is opened (R-120). */
export function registerServiceWorker(updateByItself = false): void {
  if (!shouldEnableServiceWorker()) {
    // Defensive: unregister any leftover SWs from previous experiments
    // so the editor preview never serves stale content.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          regs.forEach((r) => r.unregister());
        })
        .catch((err) => logger.debug("[pwa] leftover SW cleanup failed", err));
    }
    return;
  }

  const swUrl = `${import.meta.env.BASE_URL}sw.js`;
  wb = new Workbox(swUrl, { scope: import.meta.env.BASE_URL });

  if (updateByItself) watchOpening();
  const tell = () => updateListeners.forEach((fn) => fn());

  wb.addEventListener("waiting", (event) => {
    waitingWorker = (event.sw ?? null) as ServiceWorker | null;
    tookOver = false;
    tell();
    void takeByItself();
  });

  wb.addEventListener("controlling", () => {
    // New SW took control → reload to pick up fresh assets. But another tab may
    // have asked for it, or it came too late: then this page's reader decides.
    if (asked || mayReloadByItself()) return reloadForUpdate();
    tookOver = true;
    // The old page's files are gone: opening a part not loaded yet needs the new one.
    window.addEventListener("vite:preloadError", (e) => {
      e.preventDefault();
      reloadForUpdate();
    });
    tell();
  });

  // A service worker reaching "activated" has just filled its precache (the
  // app shell): save the notes and the current map with it, then re-read.
  wb.addEventListener("activated", () => {
    notifyCacheStateChange();
    void autoSaveForNewShell();
  });

  navigator.serviceWorker.addEventListener("controllerchange", notifyCacheStateChange);

  wb.register()
    .then(() => autoSaveForNewShell())
    .catch((err) => {
      logger.warn("[pwa] service worker registration failed", err);
    });
}

export function onUpdateAvailable(fn: () => void): () => void {
  updateListeners.add(fn);
  // If an update is already waiting, fire immediately.
  if (waitingWorker || tookOver) queueMicrotask(fn);
  return () => updateListeners.delete(fn);
}

/**
 * Subscribe to events that can change what is stored offline — a
 * newly-activated service worker, this page's controller changing, or a
 * save or clear from the offline menu.
 */
export function onCacheStateChange(fn: () => void): () => void {
  cacheStateListeners.add(fn);
  return () => cacheStateListeners.delete(fn);
}

export function activateUpdate(): void {
  if (!wb || !waitingWorker || tookOver) {
    reloadForUpdate();
    return;
  }
  asked = true;
  wb.messageSkipWaiting();
}

/** The page reloads once the new worker controls it, if it may still do so then. */
async function takeByItself(): Promise<void> {
  if (!mayReloadByItself() || !(await onlyTab())) return;
  if (mayReloadByItself()) wb?.messageSkipWaiting();
}

/** Manually trigger a service-worker update check. */
export async function checkForUpdate(): Promise<void> {
  if (!wb) return;
  try {
    await wb.update();
  } catch (err) {
    logger.warn("[pwa] update check failed", err);
  }
}

export interface ReloadResult {
  ok: boolean;
  /** Set when nothing was done because the device is offline. */
  reason?: "offline";
}

/**
 * What "Get the latest atlas" should actually do.
 *
 * The old implementation only called `wb.update()`, which checks for a new
 * service-worker script. That misses the common case entirely: the DM
 * publishes new atlas content or replaces an image under the same filename,
 * the app shell is byte-identical, so no new SW exists and the player keeps
 * reading cached content while the UI reports success.
 *
 * So: drop the content caches, check for a new shell, then reload. The reload
 * re-fetches everything from the network and repopulates the caches.
 *
 * Refuses to run while offline — clearing the caches with no network would
 * turn a working offline atlas into a blank page, which is the one thing a DM
 * at a table with bad wifi cannot afford.
 */
export async function reloadLatestAtlas(): Promise<ReloadResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { ok: false, reason: "offline" };
  }

  await deleteContentCaches();

  await checkForUpdate();

  window.location.reload();
  return { ok: true };
}

async function deleteContentCaches(): Promise<void> {
  if (!("caches" in window)) return;
  await Promise.all(
    CONTENT_CACHES.map((name) =>
      caches.delete(name).catch((err) => {
        logger.warn(`[pwa] could not clear cache ${name}`, err);
        return false;
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// What is stored for offline use
// ---------------------------------------------------------------------------

/** Workbox names its precache `workbox-precache-v2-<scope>`. */
const PRECACHE_PREFIX = "workbox-precache";
/** localStorage key: the app shell the last automatic save was made for. */
const AUTO_SAVED_SHELL_KEY = "atlas-offline-auto-saved-shell";

/**
 * What would work with no network, read from the caches themselves:
 * - "none": no service worker, no app shell, or the notes (`atlas.json` and
 *   `search-index.json`) are missing;
 * - "notes": shell and notes are stored, but not every layer of this map;
 * - "notes-map-online": shell and notes are stored, but this map's pictures
 *   come from another site (or it has none of its own), so it can't be saved;
 * - "notes-and-map": shell, notes and every layer of this map;
 * - "everything": shell, notes and every map, picture and sound the atlas names.
 * Portraits and audio are cached as they are opened, so any state but
 * "none" also means "pictures you have opened".
 */
export type OfflineCoverage =
  "none" | "notes" | "notes-map-online" | "notes-and-map" | "everything";

export type SaveForOfflineResult =
  { ok: true } | { ok: false; reason: "offline" | "failed" | "full" | "unsupported" };

function atlasDataUrls(): string[] {
  return [
    normalizeAtlasAssetUrl("atlas/atlas.json"),
    normalizeAtlasAssetUrl("atlas/search-index.json"),
  ];
}

/** The files the atlas.json read last names. The service worker can store a newer one at any time. */
let atlasAssets: { text: string; urls: string[] } | null = null;

/**
 * Every map, picture and sound `atlas.json` names, also one inside a story. A
 * value that is a file name counts whole, spaces and all; HTML is parsed, so a
 * name in it does too. A note's raw `body` is left out: the page shows
 * `bodyHtml`. Written as the cache lists them (`storedPaths`). Only what this
 * site ships: the file is the player's own atlas.
 */
export function assetUrlsIn(atlasJson: string): string[] {
  const found = new Set<string>();
  const add = (src: string) => found.add(src);
  const read = (v: unknown): void => {
    if (typeof v === "string") {
      if (/^\/?atlas\/assets\/[^"<>\n]+$/.test(v)) add(v);
      else if (v.includes("atlas/assets/") && v.includes("<")) assetsInHtml(v).forEach(add);
    } else if (v && typeof v === "object") {
      for (const [key, value] of Object.entries(v)) if (key !== "body") read(value);
    }
  };
  read(JSON.parse(atlasJson));
  return [...new Set([...found].map((src) => pathOf(normalizeAtlasAssetUrl(src))))];
}

/** This site's own files that a piece of HTML shows or links to. */
function assetsInHtml(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("[src], [href]")].flatMap((el) => {
    const url = el.getAttribute("src") ?? el.getAttribute("href") ?? "";
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) return [];
    return /atlas\/assets\/[^?#]+/.exec(url)?.[0] ?? [];
  });
}

/** A URL's path as the browser writes it; the origin doesn't matter. */
const pathOf = (url: string) => new URL(url, "https://atlas.invalid/").pathname;

/** The files the stored atlas.json names, read again each time; null when it can't be read. */
async function storedAtlasAssets(): Promise<string[] | null> {
  try {
    const res = await (await caches.open(ATLAS_DATA_CACHE)).match(atlasDataUrls()[0]);
    const text = await res!.text();
    if (atlasAssets?.text !== text) atlasAssets = { text, urls: assetUrlsIn(text) };
    return atlasAssets.urls;
  } catch {
    return null;
  }
}

/** Everything the atlas names is stored. One read of the cache's list, however many files. */
async function wholeAtlasStored(): Promise<boolean> {
  const wanted = await storedAtlasAssets();
  if (!wanted || wanted.length === 0) return false;
  const have = await storedPaths();
  return wanted.every((u) => have.has(u));
}

async function storedPaths(): Promise<Set<string>> {
  const keys = await (await caches.open(ATLAS_ASSETS_CACHE)).keys();
  return new Set(keys.map((r) => pathOf(r.url)));
}

function isExternal(src: string): boolean {
  return /^(https?:|data:|blob:)/i.test(src);
}

/** Local layer URLs of a map, built like the viewer builds them. External
 *  layers (http, data, blob) are never promised offline and are left out. */
function localLayerUrls(layerSrcs: readonly string[]): string[] {
  const urls = layerSrcs
    .filter((src) => src && !isExternal(src))
    .map((src) => normalizeAtlasAssetUrl(src));
  return [...new Set(urls)];
}

async function hasWorker(): Promise<boolean> {
  const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
  if (!sw) return false;
  if (sw.controller) return true;
  try {
    const reg = await sw.getRegistration?.();
    return !!reg?.active;
  } catch {
    return false;
  }
}

/**
 * The precached app shell, as one string that changes with every deploy that
 * changes the shell (Workbox keys carry a revision). `null` when there is no
 * service worker or no precache: caches without a worker serve nothing.
 */
async function shellSignature(): Promise<string | null> {
  if (!(await hasWorker())) return null;
  const names = (await caches.keys()).filter((n) => n.startsWith(PRECACHE_PREFIX));
  const urls: string[] = [];
  for (const name of names) {
    const cache = await caches.open(name);
    (await cache.keys()).forEach((req) => urls.push(req.url));
  }
  return urls.length > 0 ? urls.sort().join("\n") : null;
}

async function allStored(cacheName: string, urls: string[]): Promise<boolean> {
  if (!(await caches.has(cacheName))) return urls.length === 0;
  const cache = await caches.open(cacheName);
  const hits = await Promise.all(urls.map((u) => cache.match(u)));
  return hits.every(Boolean);
}

/** Read the caches and say what of the atlas works offline for this map. */
export async function getOfflineCoverage(layerSrcs: readonly string[]): Promise<OfflineCoverage> {
  if (typeof window === "undefined" || !("caches" in window)) return "none";
  try {
    if ((await shellSignature()) === null) return "none";
    if (!(await allStored(ATLAS_DATA_CACHE, atlasDataUrls()))) return "none";
    if (layerSrcs.some(isExternal)) return "notes-map-online";
    const local = localLayerUrls(layerSrcs);
    // The page can show a newer atlas than the stored one, so its own map is asked for too.
    const mapStored = await allStored(ATLAS_ASSETS_CACHE, local);
    if (mapStored && (await wholeAtlasStored())) return "everything";
    if (local.length === 0) return "notes-map-online";
    return mapStored ? "notes-and-map" : "notes";
  } catch (err) {
    logger.warn("[pwa] could not read the offline caches", err);
    return "none";
  }
}

/** Files fetched at once: more only fight each other on a phone's connection. */
const SAVES_AT_ONCE = 4;

/**
 * Ask the site for each URL and store it. "no-cache" checks with the server,
 * so a map replaced under the same name is refreshed (`put` replaces the older
 * copy; the `atlas-assets` route is CacheFirst), but a map the page has just
 * downloaded is not downloaded a second time. One file that fails doesn't stop
 * the others; it is reported at the end.
 */
async function storeFresh(
  cacheName: string,
  urls: string[],
  onStored?: (bytes: number) => void,
): Promise<void> {
  if (urls.length === 0) return;
  const cache = await caches.open(cacheName);
  const queue = [...urls];
  let failed: unknown = null;
  const work = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        const res = await fetch(url, { cache: "no-cache" });
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        const bytes = onStored ? Number(res.headers.get("content-length") ?? 0) : 0;
        await cache.put(url, res);
        onStored?.(bytes);
      } catch (err) {
        failed ??= err;
        // No space or no network: the rest would only fail the same way.
        if (isFull(err) || !navigator.onLine) queue.length = 0;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SAVES_AT_ONCE, urls.length) }, work));
  if (failed) throw failed;
}

/** Store the notes; `revealed.json` too, which a site built earlier may lack. */
async function storeNotes(): Promise<void> {
  await storeFresh(ATLAS_DATA_CACHE, atlasDataUrls());
  await storeFresh(ATLAS_DATA_CACHE, [normalizeAtlasAssetUrl("atlas/revealed.json")]).catch(
    () => undefined,
  );
}

/**
 * Keep the heading font as well: on a first visit it came in before the
 * service worker could store it. A missing font only changes the look.
 */
async function storeDisplayFont(): Promise<void> {
  try {
    const css = await caches.open(FONT_CSS_CACHE);
    if (await css.match(DISPLAY_FONT_CSS)) return;
    const res = await fetch(DISPLAY_FONT_CSS);
    if (!res.ok) return;
    const files = [...(await res.clone().text()).matchAll(/url\((https:[^)]+)\)/g)].map(
      (m) => m[1],
    );
    await storeFresh(FONT_FILES_CACHE, files);
    await css.put(DISPLAY_FONT_CSS, res);
  } catch (err) {
    logger.debug("[pwa] the heading font was not stored", err);
  }
}

const isFull = (err: unknown) => err instanceof DOMException && err.name === "QuotaExceededError";

const saveFailure = (err: unknown): SaveForOfflineResult => {
  logger.warn("[pwa] could not save the atlas for offline use", err);
  return { ok: false, reason: isFull(err) ? "full" : "failed" };
};

/**
 * Store the notes and this map's layers in the same caches the service worker
 * reads from, so they work with no network. Only URLs the player build itself
 * serves are fetched (atlas data and the map's own layers).
 */
export async function saveForOffline(layerSrcs: readonly string[]): Promise<SaveForOfflineResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { ok: false, reason: "offline" };
  }
  if (!("caches" in window)) return { ok: false, reason: "unsupported" };
  try {
    await storeNotes();
    await storeFresh(ATLAS_ASSETS_CACHE, localLayerUrls(layerSrcs));
    void storeDisplayFont();
    return { ok: true };
  } catch (err) {
    return saveFailure(err);
  } finally {
    notifyCacheStateChange();
  }
}

export interface SaveProgress {
  done: number;
  total: number;
  /** Bytes the server said it sent, for the files stored so far. */
  bytes: number;
}

/**
 * "Save the whole atlas": the notes, then every map, picture and sound the
 * atlas names, so moving between maps works with no network. A file already
 * stored is left alone when its name changes with its content; any other is
 * asked for again, which costs little when it is the same. Stopping half way
 * keeps what came in, and the next try goes on from there.
 */
export function saveWholeAtlas(
  onProgress?: (p: SaveProgress) => void,
): Promise<SaveForOfflineResult> {
  // The menu can close and open again while a save runs: join it.
  savingAll ??= saveAll(onProgress).finally(() => (savingAll = null));
  return savingAll;
}

let savingAll: Promise<SaveForOfflineResult> | null = null;

/**
 * A file the build named by its hash (8 to 64 of 0-9a-f). A v1 atlas keeps a
 * map's own file name, so a new picture can come under the old name (R-88).
 */
const NAMED_BY_CONTENT = /\/[0-9a-f]{8,64}(\.fog)?\.[a-z0-9]+$/;

async function saveAll(onProgress?: (p: SaveProgress) => void): Promise<SaveForOfflineResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { ok: false, reason: "offline" };
  }
  if (!("caches" in window)) return { ok: false, reason: "unsupported" };
  try {
    await storeNotes();
    const all = await storedAtlasAssets();
    if (!all) return { ok: false, reason: "failed" };
    const have = await storedPaths();
    const missing = all.filter((u) => !have.has(u) || !NAMED_BY_CONTENT.test(u));
    const p: SaveProgress = { done: 0, total: missing.length, bytes: 0 };
    onProgress?.({ ...p });
    await storeFresh(ATLAS_ASSETS_CACHE, missing, (bytes) => {
      p.done++;
      p.bytes += bytes;
      onProgress?.({ ...p });
    });
    void storeDisplayFont();
    // Ask the browser not to clear it when the phone runs low on space.
    void navigator.storage?.persist?.().catch(() => undefined);
    return { ok: true };
  } catch (err) {
    return saveFailure(err);
  } finally {
    notifyCacheStateChange();
  }
}

/**
 * Delete the stored atlas content (notes, maps, pictures). The app shell stays,
 * so saving again can make it work offline again without
 * waiting for a new service worker.
 */
export async function clearOfflineCache(): Promise<void> {
  await deleteContentCaches();
  notifyCacheStateChange();
}

// ---------------------------------------------------------------------------
// The map on screen and what is stored for it: one read, shared by every view
// ---------------------------------------------------------------------------

export interface OfflineMap {
  /** Changes whenever the map or its layers change (e.g. map id + srcs). */
  key: string;
  /** `src` of every layer, as in `atlas.json`. */
  layerSrcs: readonly string[];
}

let currentMap: OfflineMap | null = null;
let coverage: OfflineCoverage | null = null;
let readId = 0;
const coverageListeners = new Set<() => void>();

/** What is stored for the map on screen; `null` until the first read ends. */
export function getOfflineCoverageSnapshot(): OfflineCoverage | null {
  return coverage;
}

export function subscribeOfflineCoverage(fn: () => void): () => void {
  coverageListeners.add(fn);
  return () => coverageListeners.delete(fn);
}

/** Re-read the caches for the map on screen and tell subscribers. */
export async function refreshOfflineCoverage(): Promise<void> {
  if (!currentMap) return;
  const id = ++readId;
  const next = await getOfflineCoverage(currentMap.layerSrcs);
  // Only the newest read wins; an older one may describe another map.
  if (id !== readId || next === coverage) return;
  coverage = next;
  coverageListeners.forEach((fn) => fn());
}

/** Tell the offline store which map is on screen. */
export function setOfflineMap(map: OfflineMap | null): void {
  if (map?.key === currentMap?.key) return;
  currentMap = map;
  if (!map) return;
  void refreshOfflineCoverage();
  void autoSaveForNewShell();
}

function readAutoSavedShell(): string | null {
  try {
    return window.localStorage.getItem(AUTO_SAVED_SHELL_KEY);
  } catch {
    return null;
  }
}

function writeAutoSavedShell(signature: string): void {
  try {
    window.localStorage.setItem(AUTO_SAVED_SHELL_KEY, signature);
  } catch {
    // Private mode: the next load saves again, which is harmless.
  }
}

let autoSaving = false;

/**
 * Installing the app saves the notes and the map on screen. Runs once per
 * app shell: on the first install and after each deploy that brings a new
 * service worker, which also refreshes that map's layers. A cleared cache, or
 * a file that failed to download, is not retried until the next deploy.
 */
export async function autoSaveForNewShell(): Promise<void> {
  if (autoSaving || !currentMap || !("caches" in window)) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  autoSaving = true;
  try {
    const signature = await shellSignature();
    if (signature === null || signature === readAutoSavedShell()) return;
    const result = await saveForOffline(currentMap.layerSrcs);
    // Once tried, this shell is done, even if a file failed: otherwise every
    // load would re-fetch the notes. The menu shows what is missing, and its
    // Save item retries. Only a save that never ran (offline) tries again.
    if (result.ok || result.reason !== "offline") writeAutoSavedShell(signature);
  } catch (err) {
    logger.warn("[pwa] automatic offline save failed", err);
  } finally {
    autoSaving = false;
  }
}

// ---------------------------------------------------------------------------
// Installing on a phone or computer
// ---------------------------------------------------------------------------

/** Chrome's and Edge's install event; not in TypeScript's DOM types. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

/**
 * How this device can install the atlas: "prompt" when the browser offers it,
 * "ios" where only the Share menu can, "none" when installed already or not
 * possible.
 */
export type InstallWay = "prompt" | "ios" | "none";

let installEvent: InstallPromptEvent | null = null;
const installListeners = new Set<() => void>();

const isInstalled = () =>
  !!window.matchMedia?.("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;

/** iPhone and iPad, whose browsers have no install event (an iPad calls itself a Mac). */
const isIos = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

export function getInstallWay(): InstallWay {
  if (typeof window === "undefined" || isInstalled()) return "none";
  if (installEvent) return "prompt";
  return isIos() ? "ios" : "none";
}

export function subscribeInstall(fn: () => void): () => void {
  installListeners.add(fn);
  return () => installListeners.delete(fn);
}

/** Keep the browser's offer for the menu's Install item. Called once, before the first render. */
export function watchInstallPrompt(): void {
  const set = (e: InstallPromptEvent | null) => {
    installEvent = e;
    installListeners.forEach((fn) => fn());
  };
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    set(e as InstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => set(null));
}

/** Open the browser's own install question. It can be asked once per offer. */
export async function promptInstall(): Promise<void> {
  const e = installEvent;
  installEvent = null;
  installListeners.forEach((fn) => fn());
  await e?.prompt();
}
