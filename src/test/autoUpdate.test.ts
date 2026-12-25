// @vitest-environment jsdom
/** R-120: a new version is taken by itself only as the atlas is opened, else the player is asked. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const on: Record<string, (event?: unknown) => void> = {};
const skipWaiting = vi.fn();
vi.mock("workbox-window", () => ({
  Workbox: class {
    addEventListener(type: string, fn: (event?: unknown) => void) {
      on[type] = fn;
    }
    register = () => Promise.resolve();
    messageSkipWaiting = skipWaiting;
  },
}));

const reload = vi.fn();
let tabs: number;
let online: boolean;
let now: number;

/** The page as it is opened; a new call is the next page of the same tab. */
async function open(updateByItself = true) {
  vi.resetModules();
  const pwa = await import("@/pwa");
  pwa.registerServiceWorker(updateByItself);
  const told = vi.fn();
  pwa.onUpdateAvailable(told);
  return { ...pwa, told };
}
const newVersionIsReady = async () => {
  on.waiting({ sw: {} });
  await new Promise((r) => setTimeout(r));
};

beforeEach(() => {
  tabs = 1;
  online = true;
  now = 500;
  vi.stubEnv("PROD", true);
  vi.stubGlobal("location", { ...window.location, reload });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  Object.defineProperty(navigator, "onLine", { get: () => online, configurable: true });
  Object.defineProperty(navigator, "serviceWorker", {
    value: { controller: null, addEventListener: () => {}, getRegistration: async () => undefined },
    configurable: true,
  });
  Object.defineProperty(navigator, "locks", {
    value: {
      request: () => Promise.resolve(),
      query: async () => ({ held: Array(tabs).fill({ name: "atlas-open" }) }),
    },
    configurable: true,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  sessionStorage.clear();
});

it("takes it as the atlas is opened, and not again in the page that follows", async () => {
  await open();
  await newVersionIsReady();
  expect(skipWaiting).toHaveBeenCalledTimes(1);
  on.controlling();
  expect(reload).toHaveBeenCalledTimes(1);

  await open();
  await newVersionIsReady();
  on.controlling();
  expect(skipWaiting).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(1);
});

it.each([
  ["the player has touched the page", () => fireTouch("pointerdown")],
  ["the player has scrolled", () => fireTouch("wheel")],
  ["the download finished late", () => (now = 60_000)],
  ["there is no connection", () => (online = false)],
  ["another tab of the atlas is open", () => (tabs = 2)],
])("only asks when %s, and reloads on Refresh", async (_, happen) => {
  const pwa = await open();
  happen();
  await newVersionIsReady();
  expect(skipWaiting).not.toHaveBeenCalled();
  expect(pwa.told).toHaveBeenCalled();
  pwa.activateUpdate();
  on.controlling();
  expect(reload).toHaveBeenCalledTimes(1);
});
const fireTouch = (type: string) => window.dispatchEvent(new Event(type));

it("a page someone reads stays when another tab takes the new version", async () => {
  const pwa = await open();
  fireTouch("keydown");
  on.controlling();
  expect(reload).not.toHaveBeenCalled();
  expect(pwa.told).toHaveBeenCalled();
  // The worker is already the new one: Refresh reloads without waiting for it.
  pwa.activateUpdate();
  expect(reload).toHaveBeenCalledTimes(1);
  // So does a part of the old page that can't be loaded any more.
  reload.mockClear();
  window.dispatchEvent(new Event("vite:preloadError", { cancelable: true }));
  expect(reload).toHaveBeenCalled();
});

it("never by itself in the editor", async () => {
  await open(false);
  await newVersionIsReady();
  expect(skipWaiting).not.toHaveBeenCalled();
});
