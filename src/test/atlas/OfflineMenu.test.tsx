/**
 * The offline menu and banner say what is actually stored (eval-2026-10/25).
 * The menu used to say "Available offline" whenever a service worker
 * controlled the page, even right after "Clear offline cache" had emptied
 * every cache.
 *
 * `@/pwa` is replaced by a stand-in for its shared offline store: one
 * coverage value that save and clear change and announce, as the real store
 * does. `src/test/pwa.test.ts` covers reading the caches into that value.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

type Coverage = "none" | "notes" | "notes-map-online" | "notes-and-map" | "everything";
const pwa = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    coverage: null as Coverage | null,
    updateWaiting: false,
    install: "none" as "none" | "ios" | "prompt",
  };
  const set = (c: Coverage) => {
    state.coverage = c;
    listeners.forEach((fn) => fn());
  };
  return {
    state,
    listeners,
    set,
    saveWholeAtlas: vi.fn(
      async (_onProgress?: unknown): Promise<{ ok: true } | { ok: false; reason: string }> => {
        set("everything");
        return { ok: true };
      },
    ),
    clearOfflineCache: vi.fn(async () => set("none")),
    refreshOfflineCoverage: vi.fn(async () => {}),
    promptInstall: vi.fn(async () => {}),
  };
});

vi.mock("@/pwa", () => ({
  activateUpdate: vi.fn(),
  reloadLatestAtlas: vi.fn(async () => ({ ok: true })),
  onUpdateAvailable: (fn: () => void) => {
    if (pwa.state.updateWaiting) queueMicrotask(fn);
    return () => {};
  },
  shouldEnableServiceWorker: () => true,
  subscribeOfflineCoverage: (fn: () => void) => {
    pwa.listeners.add(fn);
    return () => pwa.listeners.delete(fn);
  },
  getOfflineCoverageSnapshot: () => pwa.state.coverage,
  refreshOfflineCoverage: pwa.refreshOfflineCoverage,
  saveWholeAtlas: pwa.saveWholeAtlas,
  clearOfflineCache: pwa.clearOfflineCache,
  subscribeInstall: () => () => {},
  getInstallWay: () => pwa.state.install,
  promptInstall: pwa.promptInstall,
}));

import { OfflineMenu, OfflineStatus } from "@/atlas/OfflineStatus";
import { UpdateNotice } from "@/atlas/UpdateNotice";

const SAVE = /save the whole atlas/i;
const NOTES = "Works offline: the stories, and pictures you have opened";
const MAP_AND_NOTES = "Works offline: the map in view, the stories, and pictures you have opened";
const EVERYTHING = "Works offline: the whole atlas";

function openMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: /offline/i }), { key: "Enter" });
}

beforeEach(() => {
  pwa.state.coverage = "none";
  pwa.state.install = "none";
  pwa.listeners.clear();
  vi.clearAllMocks();
});

describe("OfflineMenu", () => {
  it("before saving, says nothing is saved and offers to save the atlas", async () => {
    render(<OfflineMenu />);
    openMenu();
    expect(await screen.findByText("Not saved on this device yet")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: SAVE })).toBeInTheDocument();
    expect(screen.queryByText(/works offline/i)).not.toBeInTheDocument();
  });

  it("re-reads the caches each time it opens", async () => {
    render(<OfflineMenu />);
    openMenu();
    await screen.findByText("Not saved on this device yet");
    expect(pwa.refreshOfflineCoverage).toHaveBeenCalled();
  });

  it("after a visit stored only the notes, says so and still offers the map", async () => {
    pwa.state.coverage = "notes";
    render(<OfflineMenu />);
    openMenu();
    expect(await screen.findByText(NOTES)).toBeInTheDocument();
    expect(screen.getByText("The map in view is not saved yet")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: SAVE })).toBeInTheDocument();
  });

  it("for a map whose pictures live on another site, claims only the notes", async () => {
    pwa.state.coverage = "notes-map-online";
    render(<OfflineMenu />);
    openMenu();
    expect(await screen.findByText(NOTES)).toBeInTheDocument();
    expect(
      screen.getByText("The pictures of the map in view come from another site and can't be saved"),
    ).toBeInTheDocument();
    expect(screen.queryByText(MAP_AND_NOTES)).not.toBeInTheDocument();
    // The other maps can still be saved.
    expect(screen.getByRole("menuitem", { name: SAVE })).toBeInTheDocument();
  });

  it("saving shows how far it is, stays open, and then says the whole atlas is here", async () => {
    let finish: () => void = () => {};
    pwa.saveWholeAtlas.mockImplementationOnce(async (onProgress) => {
      (onProgress as (p: object) => void)({ done: 12, total: 40, bytes: 18_200_000 });
      await new Promise<void>((r) => (finish = r));
      pwa.set("everything");
      return { ok: true };
    });
    render(<OfflineMenu />);
    openMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: SAVE }));

    expect(await screen.findByText("Saving… 12 of 40 files, 18 MB")).toBeInTheDocument();
    act(() => finish());
    expect(await screen.findByText(EVERYTHING)).toBeInTheDocument();
    expect(screen.getByText("The whole atlas is saved here")).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: SAVE })).not.toBeInTheDocument();
  });

  it("after clearing, stops claiming offline until something is saved again", async () => {
    pwa.state.coverage = "notes-and-map";
    render(<OfflineMenu />);
    openMenu();
    await screen.findByText(MAP_AND_NOTES);
    expect(screen.getByText(/your own notes and visited places stay/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: /remove the saved copy/i }));

    await waitFor(() => expect(pwa.clearOfflineCache).toHaveBeenCalled());
    openMenu();
    expect(await screen.findByText("Not saved on this device yet")).toBeInTheDocument();
    expect(screen.queryByText(/works offline/i)).not.toBeInTheDocument();
  });

  it("follows the shared store when the caches change behind its back", async () => {
    render(<OfflineMenu />);
    act(() => pwa.set("notes"));
    openMenu();
    expect(await screen.findByText(NOTES)).toBeInTheDocument();
  });

  it("says so when the browser can't save for offline", async () => {
    pwa.saveWholeAtlas.mockImplementationOnce(async () => ({
      ok: false,
      reason: "unsupported",
    }));
    render(<OfflineMenu />);
    openMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: SAVE }));
    expect(
      await screen.findByText("This browser can't keep pages for offline use"),
    ).toBeInTheDocument();
  });

  it("offers to install only where that can work", async () => {
    const { unmount } = render(<OfflineMenu />);
    openMenu();
    await screen.findByText("Not saved on this device yet");
    expect(screen.queryByText(/install/i)).not.toBeInTheDocument();
    unmount();

    pwa.state.install = "ios";
    const ios = render(<OfflineMenu />);
    openMenu();
    expect(await screen.findByText(/tap Share in your browser/)).toBeInTheDocument();
    ios.unmount();

    pwa.state.install = "prompt";
    render(<OfflineMenu />);
    openMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: /install as an app/i }));
    expect(pwa.promptInstall).toHaveBeenCalled();
  });
});

describe("OfflineStatus banner while offline", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
  });

  it.each([
    [null, "Offline: checking what is saved"],
    ["none", "Offline: the atlas isn't saved on this device"],
    ["notes", "Offline: showing the saved stories; this map isn't saved"],
    ["notes-map-online", "Offline: showing the saved stories; this map needs the internet"],
    ["notes-and-map", "Offline: showing the saved map and stories"],
    ["everything", "Offline: the whole atlas is saved here"],
  ] as const)("coverage %s: %s", (coverage, banner) => {
    pwa.state.coverage = coverage;
    render(<OfflineStatus />);
    expect(screen.getByRole("status")).toHaveTextContent(banner);
  });

  it("shows no banner while online", () => {
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    render(<OfflineStatus />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("OfflineStatus when the atlas is opened with a connection that leads nowhere", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("says so though the browser calls itself online, and stops once the site answers", async () => {
    vi.useFakeTimers();
    const ask = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", ask);
    pwa.state.coverage = "notes-and-map";
    render(<OfflineStatus />);
    await act(async () => {});
    // Once may be a phone that just woke up.
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Offline: showing the saved map and stories",
    );
    ask.mockResolvedValue(new Response(null));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    // It asks no more once it has had an answer.
    const asked = ask.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(300_000));
    expect(ask).toHaveBeenCalledTimes(asked);
  });

  it("forgets one miss while the tab is away, also one it was still waiting for", async () => {
    vi.useFakeTimers();
    let miss = () => {};
    const ask = vi.fn(
      () => new Promise<Response>((_, no) => (miss = () => no(new TypeError("Failed to fetch")))),
    );
    vi.stubGlobal("fetch", ask);
    pwa.state.coverage = "notes-and-map";
    render(<OfflineStatus />);
    await act(async () => miss());
    const hidden = vi.spyOn(document, "hidden", "get");
    const turn = (away: boolean) =>
      act(async () => {
        hidden.mockReturnValue(away);
        document.dispatchEvent(new Event("visibilitychange"));
      });
    await turn(true);
    await turn(false);
    await act(async () => miss());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    // The second question goes out, and the tab goes away before its answer.
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    await turn(true);
    await turn(false);
    await act(async () => miss());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    await act(async () => miss());
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    await act(async () => miss());
    expect(screen.getByRole("status")).toBeInTheDocument();
    hidden.mockRestore();
  });

  it("takes no answer for none, and asks again when one comes back to the tab", async () => {
    vi.useFakeTimers();
    const silent = (_: string, { signal }: RequestInit) =>
      new Promise<Response>((_, no) => signal!.addEventListener("abort", () => no(signal!.reason)));
    const ask = vi.fn().mockResolvedValue(new Response(null));
    vi.stubGlobal("fetch", ask);
    pwa.state.coverage = "notes-and-map";
    render(<OfflineStatus />);
    await act(async () => {});
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    ask.mockImplementation(silent);
    const hidden = vi.spyOn(document, "hidden", "get");
    const turn = (away: boolean) =>
      act(async () => {
        hidden.mockReturnValue(away);
        document.dispatchEvent(new Event("visibilitychange"));
      });
    await turn(true);
    expect(ask).toHaveBeenCalledTimes(1);
    await turn(false);
    expect(ask).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(22_000));
    expect(screen.getByRole("status")).toBeInTheDocument();
    // Out of sight it doesn't ask.
    await turn(true);
    await act(() => vi.advanceTimersByTimeAsync(300_000));
    expect(ask).toHaveBeenCalledTimes(3);
    hidden.mockRestore();
  });
});

describe("UpdateNotice (P-01)", () => {
  afterEach(() => {
    pwa.state.updateWaiting = false;
  });

  it("shows nothing while no update waits", () => {
    render(<UpdateNotice />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("is placed by the map's notice dock, not fixed over the page", async () => {
    pwa.state.updateWaiting = true;
    render(<UpdateNotice />);
    const toast = await screen.findByRole("status");
    expect(toast).toHaveTextContent("The atlas has changed");
    expect(toast.className).not.toMatch(/\bfixed\b|z-\[/);
    // Full width on a phone instead of a 100px column of single words.
    expect(toast.className).toMatch(/\bw-full\b/);
  });

  it("Later hides it; Refresh and Later are 40px tap targets", async () => {
    pwa.state.updateWaiting = true;
    render(<UpdateNotice />);
    await screen.findByRole("status");
    expect(screen.getByRole("button", { name: /refresh/i }).className).toMatch(/\bh-10\b/);
    const later = screen.getByRole("button", { name: "Later" });
    expect(later.className).toMatch(/\bh-10\b/);
    fireEvent.click(later);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

it("below the desktop width the offline message has a row of its own, over nothing (R-87)", () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  render(<OfflineStatus />);
  const classes = screen.getByRole("status").className.split(" ");
  expect(classes).toContain("shrink-0");
  expect(classes).not.toContain("fixed");
  vi.restoreAllMocks();
});
