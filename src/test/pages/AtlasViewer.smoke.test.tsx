// First page-level smoke test for AtlasViewer.
//
// Renders the REAL page component against a fixture atlas and asserts it mounts
// and surfaces known content — black-box, resilient to Leaflet internals.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Hoisted above the page import by vitest so react-leaflet resolves to the mock.
vi.mock("react-leaflet", async () => {
  const { makeReactLeafletModule } = await import("../helpers/reactLeafletMock");
  return makeReactLeafletModule();
});

import { act, render, waitFor, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { MemoryRouter } from "react-router";
import AtlasViewer from "@/pages/AtlasViewer";
import {
  makeProject,
  makeMap,
  makeWorld,
  makeEntity,
  makePlacement,
  makeSearchIndex,
} from "../helpers/makeProject";
import { stableMap } from "../helpers/reactLeafletMock";
import { logger } from "@/lib/logger";
import { getCalmMode, setCalmMode, _resetCalmModeForTests } from "@/hooks/use-reduce-motion";

function stubFetch(project = makeProject()) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const body = String(url).includes("search-index") ? makeSearchIndex() : project;
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(body),
      } as unknown as Response);
    }),
  );
}

function stubFetchSearchIndexFails(project = makeProject()) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (String(url).includes("search-index")) {
        return Promise.resolve({
          ok: false,
          status: 500,
          json: () => Promise.resolve(null),
        } as unknown as Response);
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(project),
      } as unknown as Response);
    }),
  );
}

beforeEach(() => {
  stubFetch();
  vi.mocked(stableMap.fitBounds).mockClear();
  vi.mocked(stableMap.flyTo).mockClear();
  vi.mocked(stableMap.setMaxBounds).mockClear();
  // Reset location to no query params
  window.history.pushState({}, "", "/");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AtlasViewer smoke", () => {
  it("mounts, loads the atlas, and surfaces the active map name", async () => {
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    expect(document.querySelector("main#atlas-main")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("Overview"),
    );
  });

  it("isolates the map area and puts map notices in one dock inside it (P-01)", async () => {
    // An atlas without a sound has no sound button.
    const area = {
      id: "hum",
      visibility: "player" as const,
      points: [
        [0, 0],
        [100, 0],
        [100, 100],
      ] as [number, number][],
      bed: { src: "hum.ogg" },
    };
    stubFetch(makeProject({ maps: [makeMap({ soundscape: { enabled: true, areas: [area] } })] }));
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    const main = document.querySelector("main#atlas-main")!;
    // Its own stacking context: no map overlay can rise above a scrim.
    expect(main).toHaveClass("isolate");
    const dock = main.querySelector('[data-testid="map-notice-dock"]');
    expect(dock).toBeInTheDocument();
    expect(dock!.querySelector("[data-sound-control]")).toBeInTheDocument();
  });
});

describe("Load-error Try again retry (Q94)", () => {
  it("shows a Try again button on a failed load, and reaches the map after a successful retry", async () => {
    let atlasCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (String(url).includes("search-index")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(makeSearchIndex()),
          } as unknown as Response);
        }
        atlasCalls++;
        if (atlasCalls === 1) {
          return Promise.resolve({
            ok: false,
            status: 500,
            json: () => Promise.resolve(null),
          } as unknown as Response);
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(makeProject()),
        } as unknown as Response);
      }),
    );
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    const retryBtn = await screen.findByRole("button", { name: /try again/i });
    expect(screen.getByText(/failed to load atlas\.json/i)).toBeInTheDocument();

    fireEvent.click(retryBtn);

    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
    expect(atlasCalls).toBe(2);
  });

  it("clears the error and re-fetches once the browser comes back online", async () => {
    let atlasCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (String(url).includes("search-index")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(makeSearchIndex()),
          } as unknown as Response);
        }
        atlasCalls++;
        if (atlasCalls === 1) {
          return Promise.resolve({
            ok: false,
            status: 500,
            json: () => Promise.resolve(null),
          } as unknown as Response);
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(makeProject()),
        } as unknown as Response);
      }),
    );
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await screen.findByRole("button", { name: /try again/i });

    fireEvent(window, new Event("online"));

    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    expect(atlasCalls).toBe(2);
  });
});

describe("FitBoundsController (Q2)", () => {
  it("calls fitBounds on initial load with no deep link", async () => {
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(stableMap.fitBounds).toHaveBeenCalled());
    expect(stableMap.fitBounds).toHaveBeenCalledWith(
      [
        [0, 0],
        [1000, 1000],
      ],
      expect.anything(),
    );
  });

  it("skips fitBounds on initial load when a deep-link center is present", async () => {
    window.history.pushState({}, "", "/?map=overview&cx=300&cy=400&cz=1");
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    // flyTo is called for the deep-link viewport; fitBounds must not be called
    await waitFor(() => expect(stableMap.flyTo).toHaveBeenCalled());
    expect(stableMap.fitBounds).not.toHaveBeenCalled();
  });

  it("renders a Reset map view button", async () => {
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(document.querySelector('[aria-label="Reset map view"]')).toBeInTheDocument(),
    );
  });

  it("Reset keeps its name and tooltip; its map icon is hidden from screen readers (Q-04)", async () => {
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    const reset = await screen.findByRole("button", { name: "Reset map view" });
    expect(reset.getAttribute("title")).toBe("Reset view (fit map to screen)");
    const icon = reset.querySelector("svg")!;
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    // Was the fullscreen-looking "expand arrows" (lucide Maximize2).
    expect(icon.getAttribute("class")).toMatch(/\blucide-map\b/);
    expect(icon.getAttribute("class")).not.toMatch(/maximize/);
  });

  it("clicking Reset map view calls fitBounds", async () => {
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    vi.mocked(stableMap.fitBounds).mockClear(); // ignore the initial-load fit
    const resetBtn = document.querySelector<HTMLButtonElement>('[aria-label="Reset map view"]')!;
    fireEvent.click(resetBtn);
    expect(stableMap.fitBounds).toHaveBeenCalledWith(
      [
        [0, 0],
        [1000, 1000],
      ],
      expect.anything(),
    );
  });

  it("shows the map Select when the atlas has multiple maps", async () => {
    const twoMapProject = makeProject({
      worlds: [makeWorld({ defaultMapId: "map-a" })],
      maps: [
        makeMap({ id: "map-a", name: "Map A", width: 800, height: 600 }),
        makeMap({ id: "map-b", name: "Map B", width: 1200, height: 900 }),
      ],
    });
    stubFetch(twoMapProject);
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    expect(document.querySelector('[aria-label="Choose map"]')).toBeInTheDocument();
    // fitBounds fires for the initial map load (map-a: 600×800)
    expect(stableMap.fitBounds).toHaveBeenCalledWith(
      [
        [0, 0],
        [600, 800],
      ],
      expect.anything(),
    );
  });
});

describe("MapController reduced-motion (Q28)", () => {
  const originalMatchMedia = window.matchMedia;

  function stubMatchMedia(reduceMotion: boolean) {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes("prefers-reduced-motion") ? reduceMotion : false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
    vi.mocked(stableMap.setView).mockClear();
    _resetCalmModeForTests();
  });

  it("uses setView (no animation) when prefers-reduced-motion is active", async () => {
    stubMatchMedia(true);
    window.history.pushState({}, "", "/?map=overview&cx=300&cy=400&cz=1");
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(stableMap.setView).toHaveBeenCalled());
    expect(stableMap.setView).toHaveBeenCalledWith([600, 300], expect.any(Number), {
      animate: false,
    });
    expect(stableMap.flyTo).not.toHaveBeenCalled();
  });

  it("uses flyTo (animated) when prefers-reduced-motion is not set", async () => {
    stubMatchMedia(false);
    window.history.pushState({}, "", "/?map=overview&cx=300&cy=400&cz=1");
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(stableMap.flyTo).toHaveBeenCalled());
    expect(stableMap.flyTo).toHaveBeenCalledWith([600, 300], expect.any(Number), { duration: 0.6 });
    expect(stableMap.setView).not.toHaveBeenCalled();
  });

  it("calm mode stops the fly-to animation even with the OS setting off", async () => {
    stubMatchMedia(false);
    setCalmMode(true);
    window.history.pushState({}, "", "/?map=overview&cx=300&cy=400&cz=1");
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(stableMap.setView).toHaveBeenCalled());
    expect(stableMap.setView).toHaveBeenCalledWith([600, 300], expect.any(Number), {
      animate: false,
    });
    expect(stableMap.flyTo).not.toHaveBeenCalled();
  });

  it("puts the calm-mode switch in the toolbar's view toggles, not the sound controls", async () => {
    stubMatchMedia(false);
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    const toggle = await screen.findByRole("button", { name: /calm mode/i });
    expect(toggle.closest("header")).not.toBeNull();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(getCalmMode()).toBe(true);
    expect(screen.getAllByRole("button", { name: /calm mode/i })).toHaveLength(1);
  });
});

// Stand-in, not real Leaflet: react-leaflet is mocked, and flyTo / setView /
// fitBounds are made to throw while the map has no size, the way real
// Leaflet's projection hits `Invalid LatLng (NaN, NaN)`.
describe("Map moves wait for a sized map (audit-08)", () => {
  const originalMatchMedia = window.matchMedia;
  let size = { x: 0, y: 0 };
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  const throwIfZero = () => {
    if (size.x === 0 || size.y === 0) throw new Error("Invalid LatLng object: (NaN, NaN)");
  };

  /** Fire Leaflet's `resize` on every handler still subscribed (on minus off). */
  function fireResize() {
    const removed = new Set(
      vi
        .mocked(stableMap.off)
        .mock.calls.filter(([event]) => event === "resize")
        .map(([, handler]) => handler),
    );
    const active = vi
      .mocked(stableMap.on)
      .mock.calls.filter(([event, handler]) => event === "resize" && !removed.has(handler))
      .map(([, handler]) => handler as () => void);
    expect(active.length).toBeGreaterThan(0);
    act(() => active.forEach((h) => h()));
  }

  function stubReducedMotion(reduce: boolean) {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes("prefers-reduced-motion") ? reduce : false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }

  function renderInBoundary() {
    render(
      <ErrorBoundary>
        <MemoryRouter>
          <AtlasViewer />
        </MemoryRouter>
      </ErrorBoundary>,
    );
  }

  const panelShows = (title: string) =>
    Array.from(document.querySelectorAll("h2")).some((h) => h.textContent === title);

  beforeEach(() => {
    size = { x: 0, y: 0 };
    vi.spyOn(stableMap, "getSize").mockImplementation(() => size);
    vi.mocked(stableMap.flyTo).mockImplementation(throwIfZero);
    vi.mocked(stableMap.setView).mockImplementation(throwIfZero);
    vi.mocked(stableMap.fitBounds).mockImplementation(throwIfZero);
    vi.mocked(stableMap.on).mockClear();
    vi.mocked(stableMap.off).mockClear();
    errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.mocked(stableMap.getSize).mockRestore();
    vi.mocked(stableMap.flyTo).mockReset();
    vi.mocked(stableMap.setView).mockReset();
    vi.mocked(stableMap.fitBounds).mockReset();
    errorSpy.mockRestore();
    consoleSpy.mockRestore();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
  });

  it("does not fly while the map has no size, and flies once it gets one", async () => {
    window.history.pushState({}, "", "/?entity=iron-tower");
    renderInBoundary();
    await waitFor(() => expect(panelShows("Iron Tower")).toBe(true));
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
    expect(stableMap.flyTo).not.toHaveBeenCalled();

    // The pane becomes visible: Leaflet fires `resize` once the map has a size.
    size = { x: 800, y: 600 };
    fireResize();

    expect(stableMap.flyTo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
  });

  it("flies only to the newest target when the target changes at zero size", async () => {
    const project = makeProject({
      entities: [
        makeEntity({ id: "iron-tower", title: "Iron Tower" }),
        makeEntity({ id: "silver-lake", title: "Silver Lake" }),
      ],
      placements: [
        makePlacement({ id: "iron-tower@overview", entityId: "iron-tower", x: 500, y: 500 }),
        makePlacement({ id: "silver-lake@overview", entityId: "silver-lake", x: 200, y: 100 }),
      ],
    });
    const searchIndex = [
      ...makeSearchIndex(),
      {
        id: "silver-lake",
        title: "Silver Lake",
        type: "settlement",
        aliases: [],
        tags: [],
        summary: "A still silver lake.",
        body: "a still silver lake.",
      },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        const body = String(url).includes("search-index") ? searchIndex : project;
        return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
      }),
    );
    window.history.pushState({}, "", "/?entity=iron-tower");
    renderInBoundary();
    await waitFor(() => expect(panelShows("Iron Tower")).toBe(true));

    // Pick a second entity while the map is still hidden.
    fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeInTheDocument());
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    fireEvent.change(within(dialog).getByLabelText("Search"), { target: { value: "silver" } });
    await waitFor(() => expect(dialog.querySelector("#sp-result-silver-lake")).not.toBeNull());
    fireEvent.click(dialog.querySelector("#sp-result-silver-lake")!);
    await waitFor(() => expect(panelShows("Silver Lake")).toBe(true));

    // The first wait was cancelled.
    expect(stableMap.off).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(stableMap.flyTo).not.toHaveBeenCalled();

    size = { x: 800, y: 600 };
    fireResize();

    expect(stableMap.flyTo).toHaveBeenCalledTimes(1);
    expect(stableMap.flyTo).toHaveBeenCalledWith([900, 200], expect.any(Number), {
      duration: 0.6,
    });
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
  });

  it("uses setView without animation after the resize when reduced motion is on", async () => {
    stubReducedMotion(true);
    window.history.pushState({}, "", "/?map=overview&cx=300&cy=400&cz=1");
    renderInBoundary();
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    expect(stableMap.setView).not.toHaveBeenCalled();

    size = { x: 800, y: 600 };
    fireResize();

    expect(stableMap.setView).toHaveBeenCalledTimes(1);
    expect(stableMap.setView).toHaveBeenCalledWith([600, 300], expect.any(Number), {
      animate: false,
    });
    expect(stableMap.flyTo).not.toHaveBeenCalled();
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
  });

  it("FitBoundsController waits for a size before fitBounds", async () => {
    renderInBoundary();
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    expect(stableMap.fitBounds).not.toHaveBeenCalled();
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();

    size = { x: 800, y: 600 };
    fireResize();

    expect(stableMap.fitBounds).toHaveBeenCalledTimes(1);
    expect(stableMap.fitBounds).toHaveBeenCalledWith(
      [
        [0, 0],
        [1000, 1000],
      ],
      { animate: false },
    );
  });
});

describe("Lazy search-index loading (Q66)", () => {
  it("does not fetch search-index.json on initial load", async () => {
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("search-index"))).toBe(false);
  });

  it("fetches search-index.json once on first search-open, showing a loading state first", async () => {
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("search-index"))).toBe(false);

    fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);
    expect(
      Array.from(document.querySelectorAll('[role="status"]')).some((el) =>
        el.textContent?.includes("Loading search"),
      ),
    ).toBe(true);

    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeInTheDocument());
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes("search-index")).length,
    ).toBe(1);
  });

  it("shows only what the loaded atlas has, when the stored search list is older (R-88)", async () => {
    const project = makeProject({
      entities: [makeEntity({ id: "iron-tower", title: "Iron Tower", body: "Rebuilt in stone." })],
    });
    const older = [
      { ...makeSearchIndex()[0], summary: "Seat of the traitor.", bodyText: "Zorvane lives here." },
      { ...makeSearchIndex()[0], id: "gone", title: "Zorvane", bodyText: "The traitor." },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        const body = String(url).includes("search-index") ? older : project;
        return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
      }),
    );
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);
    const dialog = await screen.findByRole("dialog");
    const search = (value: string) =>
      fireEvent.change(within(dialog).getByLabelText("Search"), { target: { value } });
    search("stone");
    await waitFor(() => expect(dialog.querySelector("#sp-result-iron-tower")).not.toBeNull());
    for (const word of ["zorvane", "traitor"]) {
      search(word);
      await waitFor(() => expect(dialog.querySelector('[id^="sp-result-"]')).toBeNull());
    }
  });

  it("does not re-fetch search-index.json when search is closed and reopened", async () => {
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());

    fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeInTheDocument());

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeInTheDocument());

    fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeInTheDocument());

    const fetchMock = vi.mocked(fetch);
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes("search-index")).length,
    ).toBe(1);
  });

  it("keeps the map rendered and logs via the logger seam when the search index fails to load (Q89)", async () => {
    stubFetchSearchIndexFails();
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());

    fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);

    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    // The failure must not blank the page — the map stays up, no error screen.
    expect(document.querySelector("main#atlas-main")).toBeInTheDocument();
    expect(screen.queryByText(/atlas not built yet/i)).not.toBeInTheDocument();
    // Search degrades to a usable-but-empty palette instead of hanging on "Loading search…".
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeInTheDocument());

    errorSpy.mockRestore();
  });
});

describe("Escape closes the desktop entity reading panel (N129)", () => {
  it("closes the open entity panel on Escape when nothing else is open", async () => {
    window.history.pushState({}, "", "/?entity=iron-tower");
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(
        Array.from(document.querySelectorAll("h2")).some((h) => h.textContent === "Iron Tower"),
      ).toBe(true),
    );

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() =>
      expect(
        Array.from(document.querySelectorAll("h2")).some((h) => h.textContent === "Iron Tower"),
      ).toBe(false),
    );
    expect(document.querySelector('[aria-label="Close panel"]')).not.toBeInTheDocument();
  });

  it("closes search before the entity panel — Escape handles them in order, one per press", async () => {
    window.history.pushState({}, "", "/?entity=iron-tower");
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(
        Array.from(document.querySelectorAll("h2")).some((h) => h.textContent === "Iron Tower"),
      ).toBe(true),
    );

    fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeInTheDocument());

    // First Escape closes search only — the entity panel stays open.
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeInTheDocument());
    expect(
      Array.from(document.querySelectorAll("h2")).some((h) => h.textContent === "Iron Tower"),
    ).toBe(true);

    // Second Escape now closes the entity panel.
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(
        Array.from(document.querySelectorAll("h2")).some((h) => h.textContent === "Iron Tower"),
      ).toBe(false),
    );
  });
});

describe("MaxBoundsController (Q6)", () => {
  it("calls setMaxBounds on initial load with map extent plus 10% padding", async () => {
    // Default map: 1000×1000; pad = 100
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(stableMap.setMaxBounds).toHaveBeenCalled());
    expect(stableMap.setMaxBounds).toHaveBeenCalledWith([
      [-100, -100],
      [1100, 1100],
    ]);
  });

  it("calls setMaxBounds with correct padding for a non-square map", async () => {
    // 800×600 map; pad = max(800,600)*0.1 = 80
    const project = makeProject({
      maps: [makeMap({ id: "overview", width: 800, height: 600 })],
    });
    stubFetch(project);
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(stableMap.setMaxBounds).toHaveBeenCalled());
    expect(stableMap.setMaxBounds).toHaveBeenCalledWith([
      [-80, -80],
      [680, 880],
    ]);
  });

  it("calls setMaxBounds(null) when wrapX is true", async () => {
    const project = makeProject({
      maps: [makeMap({ id: "overview", width: 1000, height: 1000, wrapX: true })],
    });
    stubFetch(project);
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    await waitFor(() => expect(stableMap.setMaxBounds).toHaveBeenCalled());
    expect(stableMap.setMaxBounds).toHaveBeenCalledWith(undefined);
  });
});

describe("Search 'this map only' filter is scoped to the active map (N115)", () => {
  it("excludes an entity placed only on a different map", async () => {
    const project = makeProject({
      worlds: [makeWorld({ defaultMapId: "map-a" })],
      maps: [makeMap({ id: "map-a", name: "Map A" }), makeMap({ id: "map-b", name: "Map B" })],
      entities: [
        makeEntity({ id: "iron-tower", title: "Iron Tower" }),
        makeEntity({ id: "silver-lake", title: "Silver Lake" }),
      ],
      placements: [
        makePlacement({ id: "iron-tower@map-a", entityId: "iron-tower", mapId: "map-a" }),
        makePlacement({ id: "silver-lake@map-b", entityId: "silver-lake", mapId: "map-b" }),
      ],
    });
    const searchIndex = [
      {
        id: "iron-tower",
        title: "Iron Tower",
        type: "settlement",
        aliases: [],
        tags: [],
        summary: "A tower of black iron.",
        body: "a tower of black iron.",
      },
      {
        id: "silver-lake",
        title: "Silver Lake",
        type: "settlement",
        aliases: [],
        tags: [],
        summary: "A still silver lake.",
        body: "a still silver lake.",
      },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        const body = String(url).includes("search-index") ? searchIndex : project;
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(body),
        } as unknown as Response);
      }),
    );

    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());

    fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeInTheDocument());

    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    fireEvent.click(within(dialog).getByRole("button", { name: /this map only/i }));

    await waitFor(() => expect(within(dialog).getByText("Iron Tower")).toBeInTheDocument());
    expect(within(dialog).queryByText("Silver Lake")).not.toBeInTheDocument();
  });
});

// R-38: the phone bar is v2 only; v1 at phone width keeps its bar.
describe("AtlasViewer v1 at phone width (R-38)", () => {
  const originalMatchMedia = window.matchMedia;
  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
  });

  it("keeps ruler and calm in the bar and has no Map tools group", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes("max-width: 767px"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
    render(
      <MemoryRouter>
        <AtlasViewer />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
    const bar = within(document.querySelector("header")!);
    expect(bar.getByRole("button", { name: "Toggle distance ruler" })).toBeInTheDocument();
    expect(bar.getByRole("button", { name: /calm mode/i })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Map tools" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /done measuring/i })).not.toBeInTheDocument();
  });
});
