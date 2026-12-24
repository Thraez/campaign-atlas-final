/**
 * Q-04: hovering a region in the player viewer opens the entity's peek card.
 * A region with no entity in the atlas keeps the name-only tooltip.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";

vi.mock("react-leaflet", async () => {
  const { makeReactLeafletModule } = await import("../helpers/reactLeafletMock");
  const base = makeReactLeafletModule();
  function PolygonMock({
    children,
    eventHandlers,
    className,
  }: {
    children?: React.ReactNode;
    className?: string;
    eventHandlers?: Record<string, (e: unknown) => void>;
  }) {
    return (
      <div
        data-leaflet="Polygon"
        data-path-class={className}
        ref={(el) => {
          if (!el) return;
          // A stand-in path: the viewer sorts the real ones, which would reorder these.
          const path = document.createElement("i");
          document.createElement("p").append(path);
          eventHandlers?.add?.({ target: { getElement: () => path } });
          el.style.cssText = path.style.cssText;
        }}
        onMouseOver={(e) => eventHandlers?.mouseover?.({ originalEvent: e.nativeEvent })}
        onMouseOut={() => eventHandlers?.mouseout?.({})}
      >
        {children}
      </div>
    );
  }
  return { ...base, Polygon: PolygonMock };
});

import { render, waitFor, cleanup, fireEvent, screen, act } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import AtlasViewer from "@/pages/AtlasViewer";
import {
  makeProject,
  makeEntity,
  makeMap,
  makePlacement,
  makeSearchIndex,
} from "../helpers/makeProject";

const square: [number, number][] = [
  [0, 0],
  [100, 0],
  [100, 100],
];
const project = makeProject({
  entities: [makeEntity(), makeEntity({ id: "salt-cave", title: "Salt Cave", type: "cave" })],
  placements: [makePlacement()],
  maps: [
    makeMap({
      scale: { unitsPerPixel: 1, unitLabel: "mi" }, // no scale, no ruler
      regions: [
        {
          id: "r-linked",
          mapId: "overview",
          visibility: "player",
          name: "Cave Lands",
          entityId: "salt-cave",
          points: square,
        },
        {
          id: "r-plain",
          mapId: "overview",
          visibility: "player",
          name: "Open Plain",
          fillOpacity: 0.6,
          points: square,
        },
        {
          id: "r-missing",
          mapId: "overview",
          visibility: "player",
          name: "Ghost Hills",
          entityId: "not-in-atlas",
          points: square,
        },
      ],
    }),
  ],
});

const originalMatchMedia = window.matchMedia;
let pointerFine = true;

beforeEach(() => {
  pointerFine = true;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(String(url).includes("search-index") ? makeSearchIndex() : project),
      } as unknown as Response),
    ),
  );
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: pointerFine && query.includes("pointer: fine"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  window.history.pushState({}, "", "/");
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
});

async function renderViewer() {
  render(
    <MemoryRouter>
      <AtlasViewer />
    </MemoryRouter>,
  );
  await waitFor(() => expect(document.querySelectorAll('[data-leaflet="Polygon"]').length).toBe(3));
}

const polygons = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-leaflet="Polygon"]'));
/** The regions in `project` order. By place: a region with a note has no popup to name it. */
const NAMES = ["Cave Lands", "Open Plain", "Ghost Hills"];
const byName = (name: string) => polygons()[NAMES.indexOf(name)];
const tooltipOf = (el: HTMLElement) => el.querySelector('[data-leaflet="Tooltip"]');

describe("region highlight (R-79)", () => {
  it("lights up every region, to more than its own fill, and not while the ruler is on", async () => {
    await renderViewer();
    const fills = polygons().map((p) => {
      expect(p.dataset.pathClass).toBe("atlas-region");
      return Number(p.style.getPropertyValue("--atlas-region-hover-fill"));
    });
    // The second region is drawn at 0.6 already: a fixed hover fill would dim it.
    expect(fills[0]).toBeGreaterThan(0.18);
    expect(fills[1]).toBeGreaterThan(0.6);

    const css = fs.readFileSync(path.resolve(__dirname, "../../index.css"), "utf8");
    const rule =
      /@media \(hover: hover\) \{\s*path\.atlas-region:hover:where\(:not\(\.atlas-ruler \*\)\) \{([^}]*)\}/.exec(
        css,
      );
    expect(rule?.[1]).toContain("fill-opacity: var(--atlas-region-hover-fill");
    expect(rule?.[1]).toContain("stroke-width");

    const measuring = () => polygons()[0].closest(".atlas-ruler");
    expect(measuring()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Toggle distance ruler" }));
    expect(measuring()).not.toBeNull();
  });
});

describe("region hover card (Q-04)", () => {
  it("opens the linked entity's peek card on mouseover and closes on mouseout", async () => {
    await renderViewer();
    const region = byName("Cave Lands");
    expect(tooltipOf(region)).toBeNull();
    fireEvent.mouseOver(region);
    await screen.findByRole("dialog", { name: "Salt Cave preview" });
    fireEvent.mouseOut(region);
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Salt Cave preview" })).toBeNull(),
    );
  });

  it("has a popup only where there is no note to open (R-69)", async () => {
    await renderViewer();
    const popups = () => polygons().map((p) => !!p.querySelector('[data-leaflet="Popup"]'));
    expect(popups()).toEqual([false, true, true]);
    fireEvent.click(screen.getByRole("button", { name: "Toggle distance ruler" }));
    expect(popups()).toEqual([false, false, false]);
  });

  it("keeps the name tooltip and opens no card without an entity in the atlas", async () => {
    await renderViewer();
    vi.useFakeTimers();
    for (const name of ["Open Plain", "Ghost Hills"]) {
      const region = byName(name);
      expect(tooltipOf(region)).not.toBeNull();
      fireEvent.mouseOver(region);
    }
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the tooltip and opens no card on a coarse pointer", async () => {
    pointerFine = false;
    await renderViewer();
    const region = byName("Cave Lands");
    expect(tooltipOf(region)).not.toBeNull();
    vi.useFakeTimers();
    fireEvent.mouseOver(region);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the tooltip, no card, in ruler mode and drops an open card", async () => {
    await renderViewer();
    const region = byName("Cave Lands");
    fireEvent.mouseOver(region);
    await screen.findByRole("dialog", { name: "Salt Cave preview" });
    fireEvent.click(screen.getByRole("button", { name: "Toggle distance ruler" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Salt Cave preview" })).toBeNull(),
    );
    expect(tooltipOf(byName("Cave Lands"))).not.toBeNull();
    vi.useFakeTimers();
    fireEvent.mouseOver(byName("Cave Lands"));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
