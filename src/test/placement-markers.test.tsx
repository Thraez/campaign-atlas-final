import { render } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import React from "react";
import type { MapPlacement, Entity } from "@/atlas/content/schema";

// The last-rendered Marker's event handlers, so tests can fire Leaflet events.
const handlers = vi.hoisted(() => ({
  last: {} as Record<string, (e: unknown) => void>,
  title: "",
  html: "",
}));

// Custom Marker mock that exposes riseOnHover / riseOffset as data attributes
// so tests can assert the props are forwarded by PlacementMarkers.
vi.mock("react-leaflet", async () => {
  const { makeReactLeafletModule } = await import("./helpers/reactLeafletMock");
  const base = makeReactLeafletModule();
  return {
    ...base,
    Marker: React.forwardRef<
      HTMLDivElement,
      {
        children?: React.ReactNode;
        riseOnHover?: boolean;
        riseOffset?: number;
        eventHandlers?: Record<string, (e: unknown) => void>;
        title?: string;
        icon?: { options: { html?: unknown } };
      }
    >(function MarkerMock({ children, riseOnHover, riseOffset, eventHandlers, title, icon }, ref) {
      handlers.last = eventHandlers ?? {};
      handlers.title = title ?? "";
      handlers.html = String(icon?.options.html ?? "");
      return (
        <div
          data-leaflet="Marker"
          data-rise-on-hover={String(riseOnHover ?? false)}
          data-rise-offset={String(riseOffset ?? 0)}
          ref={ref}
        >
          {children}
        </div>
      );
    }),
  };
});

const { PlacementMarkers } = await import("@/atlas/map/PlacementMarkers");

const ENTITY: Entity = {
  id: "loc-1",
  title: "Loc One",
  type: "location",
  visibility: "player",
  aliases: [],
  tags: [],
  body: "",
  bodyHtml: "",
  frontmatter: {},
  sourcePath: "content/loc-1.md",
  links: [],
  backlinks: [],
  images: [],
};

const PLACEMENT: MapPlacement = {
  id: "p-1",
  entityId: "loc-1",
  mapId: "map-1",
  x: 200,
  y: 300,
  visibility: "player",
};

function renderMarkers(placements: MapPlacement[] = [PLACEMENT]) {
  return render(
    <PlacementMarkers
      dx={0}
      H={1000}
      placements={placements}
      entityById={new Map([["loc-1", ENTITY]])}
      onOpenEntity={vi.fn()}
      visited={new Set()}
      openId={null}
    />,
  );
}

describe("Q8 — PlacementMarkers: riseOnHover on each Marker", () => {
  it("renders a Marker for the placement", () => {
    const { container } = renderMarkers();
    const marker = container.querySelector('[data-leaflet="Marker"]');
    expect(marker).not.toBeNull();
  });

  it("passes riseOnHover=true to each Marker", () => {
    const { container } = renderMarkers();
    const marker = container.querySelector('[data-leaflet="Marker"]');
    expect(marker?.getAttribute("data-rise-on-hover")).toBe("true");
  });

  it("passes a positive riseOffset to each Marker", () => {
    const { container } = renderMarkers();
    const marker = container.querySelector('[data-leaflet="Marker"]');
    const offset = Number(marker?.getAttribute("data-rise-offset") ?? 0);
    expect(offset).toBeGreaterThan(0);
  });

  it("applies riseOnHover to every Marker when multiple placements are given", () => {
    const p2: MapPlacement = {
      id: "p-2",
      entityId: "loc-1",
      mapId: "map-1",
      x: 400,
      y: 500,
      visibility: "player",
    };
    const { container } = renderMarkers([PLACEMENT, p2]);
    const markers = container.querySelectorAll('[data-leaflet="Marker"]');
    expect(markers).toHaveLength(2);
    markers.forEach((m) => {
      expect(m.getAttribute("data-rise-on-hover")).toBe("true");
    });
  });
});

describe("PlacementMarkers: a pin that opens a map (R-83)", () => {
  const WAY: MapPlacement = { ...PLACEMENT, opensMapId: "cellar" };
  function setup(nameOf: (id: string) => string | undefined, withWays = true) {
    const onOpenEntity = vi.fn();
    const enter = vi.fn();
    const { container } = render(
      <PlacementMarkers
        dx={0}
        H={1000}
        placements={[WAY]}
        entityById={new Map([["loc-1", ENTITY]])}
        onOpenEntity={onOpenEntity}
        visited={new Set()}
        openId={null}
        ways={withWays ? { nameOf, enter } : undefined}
      />,
    );
    return { onOpenEntity, enter, container };
  }
  const press = (key: string) =>
    handlers.last.keydown?.({
      originalEvent: new KeyboardEvent("keydown", { key, cancelable: true }),
    });

  it("one click, Enter or Space enters the map, and its name says so", () => {
    const { onOpenEntity, enter, container } = setup((id) =>
      id === "cellar" ? "The Cellar" : undefined,
    );
    handlers.last.click({});
    press("Enter");
    press(" ");
    press("x");
    expect(enter.mock.calls).toEqual(Array(3).fill(["cellar", "loc-1", WAY]));
    expect(onOpenEntity).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Opens The Cellar");
    expect(handlers.title).toBe("Loc One, Location, opens the map The Cellar");
    expect(handlers.html).toContain("atlas-pin-opens");
  });

  it.each([
    ["the atlas doesn't have the map", true],
    ["nothing may be entered, as while measuring", false],
  ])("is a plain pin when %s", (_why, withWays) => {
    const { onOpenEntity, enter, container } = setup(() => undefined, withWays);
    handlers.last.click({});
    press("Enter");
    expect(onOpenEntity.mock.calls).toEqual(Array(2).fill(["loc-1", false, { through: WAY }]));
    expect(enter).not.toHaveBeenCalled();
    expect(`${container.textContent} ${handlers.title} ${handlers.html}`).not.toMatch(
      /opens|cellar/i,
    );
  });
});

describe("PlacementMarkers: keyboard opens a pin", () => {
  function setup() {
    const onOpenEntity = vi.fn();
    render(
      <PlacementMarkers
        dx={0}
        H={1000}
        placements={[PLACEMENT]}
        entityById={new Map([["loc-1", ENTITY]])}
        onOpenEntity={onOpenEntity}
        visited={new Set()}
        openId={null}
      />,
    );
    const press = (key: string, repeat = false) => {
      const originalEvent = new KeyboardEvent("keydown", { key, repeat, cancelable: true });
      handlers.last.keydown?.({ originalEvent });
      return originalEvent;
    };
    return { onOpenEntity, press };
  }

  it.each(["Enter", " "])("opens the note on %j and prevents the default", (key) => {
    const { onOpenEntity, press } = setup();
    const ev = press(key);
    expect(onOpenEntity).toHaveBeenCalledWith("loc-1", false, { through: PLACEMENT });
    expect(ev.defaultPrevented).toBe(true);
  });

  it("ignores a held key's auto-repeat", () => {
    const { onOpenEntity, press } = setup();
    press("Enter", true);
    expect(onOpenEntity).not.toHaveBeenCalled();
  });

  it("ignores other keys", () => {
    const { onOpenEntity, press } = setup();
    const ev = press("ArrowLeft");
    expect(onOpenEntity).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(false);
  });
});
