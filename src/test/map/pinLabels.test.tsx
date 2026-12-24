/**
 * Tickets 11, 20 and R-91: permanent pin labels, decided once per zoom, give
 * way to each other: of two that would overlap, the higher priority keeps its
 * permanent label, in every wrap copy; at a closer zoom both show.
 * On one mounted map, each label's mode follows the zoom both ways.
 * Real Leaflet + react-leaflet in jsdom.
 */
import { describe, it, expect } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { MapContainer, useMap } from "react-leaflet";
import L from "leaflet";
import type { Entity, MapPlacement } from "@/atlas/content/schema";
import { FlatCRS } from "@/atlas/map/flatCRS";
import { WrappedWorld } from "@/atlas/map/WrappedWorld";
import { placeBySize } from "@/atlas/pins/measureLabels";
import { makeEntity, makeMap, makePlacement } from "../helpers/makeProject";

const entities = new Map<string, Entity>([
  ["capital", makeEntity({ id: "capital", title: "Crown", type: "capital" })],
  ["town", makeEntity({ id: "town", title: "Hamlet", type: "settlement" })],
]);
// 40 map units apart: 40 px at zoom 0, 160 px at zoom 2.
const placements: MapPlacement[] = [
  makePlacement({ id: "town@overview", entityId: "town", x: 540, y: 500 }),
  makePlacement({ id: "capital@overview", entityId: "capital", x: 500, y: 500 }),
];
const map = makeMap({ wrapX: true, layers: [] });

/** Text of the labels on screen (permanent ones; hover labels open only on hover). */
function shownLabels() {
  return Array.from(document.querySelectorAll(".atlas-pin-label"))
    .map((el) => el.textContent)
    .sort();
}

/** Each pin's bound label, with the entity title from the marker's `title` ("Crown, Capital"). */
function boundLabels(m: L.Map) {
  const out: { title: string; tooltip: L.Tooltip }[] = [];
  m.eachLayer((layer) => {
    const tooltip = layer instanceof L.Marker ? layer.getTooltip() : undefined;
    if (tooltip) out.push({ title: (layer as L.Marker).options.title!.split(",")[0], tooltip });
  });
  return out;
}

/** Each pin's label as `title:mode`. */
function labelModes(m: L.Map) {
  return boundLabels(m)
    .map(({ title, tooltip }) => `${title}:${tooltip.options.permanent ? "always" : "hover"}`)
    .sort();
}

/** The bound Tooltip objects of one pin (one per wrap copy). */
function tooltipsOf(m: L.Map, title: string) {
  return boundLabels(m)
    .filter((b) => b.title === title)
    .map((b) => b.tooltip);
}

/** Mounts the map once, with all three wrap copies; returns the Leaflet map. */
function renderMap(zoom: number): L.Map {
  let leaflet: L.Map | null = null;
  render(
    <MapContainer
      ref={(m) => {
        if (m) leaflet = m;
      }}
      crs={FlatCRS}
      center={[500, 500]}
      zoom={zoom}
      style={{ width: 800, height: 600 }}
    >
      {[-map.width, 0, map.width].map((dx) => (
        <WrappedWorld
          key={dx}
          dx={dx}
          map={map}
          placements={placements}
          entityById={entities}
          showGrid={null}
          onOpenEntity={() => {}}
          visited={new Set()}
          openId={null}
        />
      ))}
    </MapContainer>,
  );
  if (!leaflet) throw new Error("map not created");
  return leaflet;
}

function zoomTo(m: L.Map, zoom: number) {
  act(() => {
    m.setZoom(zoom, { animate: false });
  });
}

const x3 = (s: string) => [s, s, s];

describe("pin label de-cluttering", () => {
  it("each label's mode follows the zoom, in and out, on one mounted map", () => {
    const m = renderMap(0);
    const collided = [...x3("Crown:always"), ...x3("Hamlet:hover")];
    const apart = [...x3("Crown:always"), ...x3("Hamlet:always")];
    // Colliding: the higher priority keeps its permanent label, in every copy.
    expect(labelModes(m)).toEqual(collided);
    expect(shownLabels()).toEqual(x3("Crown"));
    const crown = tooltipsOf(m, "Crown");
    expect(crown).toHaveLength(3);

    // Far enough apart: both show.
    zoomTo(m, 2);
    expect(labelModes(m)).toEqual(apart);
    expect(shownLabels()).toEqual([...x3("Crown"), ...x3("Hamlet")]);

    zoomTo(m, 0);
    expect(labelModes(m)).toEqual(collided);
    expect(shownLabels()).toEqual(x3("Crown"));

    // Crown's decision never changed, so its labels were never rebuilt.
    const after = tooltipsOf(m, "Crown");
    expect(after).toHaveLength(3);
    after.forEach((t) => expect(crown).toContain(t));
  });
});

/** One copy of the map at zoom 0 with these pins of Crown and Hamlet. */
function renderPins(pins: MapPlacement[], first?: React.ReactNode) {
  return render(
    <MapContainer crs={FlatCRS} center={[500, 500]} zoom={0} style={{ width: 800, height: 600 }}>
      {first}
      <WrappedWorld
        dx={0}
        map={makeMap({ layers: [] })}
        placements={pins}
        entityById={entities}
        showGrid={null}
        onOpenEntity={() => {}}
        visited={new Set()}
        openId={null}
      />
    </MapContainer>,
  );
}

/** Sets the view as it opens, as the canvas's camera does. */
function OpenAt({ zoom }: { zoom: number }) {
  const m = useMap();
  useEffect(() => {
    m.setView([500, 500], zoom, { animate: false });
  }, [m, zoom]);
  return null;
}

describe("names on a crowded map (R-91)", () => {
  it("two pins of one note, which share an id, give way to each other", () => {
    // The build names a placement `note@map`, however many pins the note has there.
    const twice = [500, 520].map((x) =>
      makePlacement({ id: "town@overview", entityId: "town", x, y: 500 }),
    );
    renderPins(twice);
    expect(document.querySelectorAll(".atlas-viewer-pin")).toHaveLength(2);
    expect(shownLabels()).toEqual(["Hamlet"]);
  });

  it("names are placed for the zoom the map opens at, set before the pins listen", () => {
    renderPins(placements, <OpenAt zoom={2} />);
    expect(shownLabels()).toEqual(["Crown", "Hamlet"]);
  });

  it("puts pins on in groups, the most important first, until all are there", async () => {
    const many = Array.from({ length: 130 }, (_, i) =>
      makePlacement({ id: `town${i}@overview`, entityId: "town", x: i * 7, y: 500 }),
    );
    // Last in the list, but the most important.
    many.push(makePlacement({ id: "capital@overview", entityId: "capital", x: 500, y: 900 }));
    renderPins(many);
    const pins = () => document.querySelectorAll(".atlas-viewer-pin").length;
    expect(pins()).toBeLessThan(131);
    expect(document.querySelector('.atlas-viewer-pin[title^="Crown"]')).not.toBeNull();
    await waitFor(() => expect(pins()).toBe(131));
  });

  it("every pin is a stop for the Tab key and says its name on focus, shown or not", () => {
    renderPins(placements);
    expect(shownLabels()).toEqual(["Crown"]);
    const hamlet = document.querySelector<HTMLElement>('.atlas-viewer-pin[title^="Hamlet"]')!;
    expect(hamlet.tabIndex).toBe(0);
    act(() => hamlet.focus());
    expect(shownLabels()).toEqual(["Crown", "Hamlet"]);
  });

  it("a name put down by its known size lies where Leaflet would put it", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const m = L.map(el, { center: [500, 500], zoom: 0, crs: FlatCRS });
    const at = (known: boolean) => {
      const marker = L.marker([480, 530]).addTo(m);
      const tip = L.tooltip({ permanent: true, direction: "top", offset: [0, -24] });
      const box = { width: 91, height: 21 };
      if (known) placeBySize(tip, box);
      const make = tip as unknown as { _initLayout(): void; _container: HTMLElement };
      const init = make._initLayout.bind(tip);
      make._initLayout = () => {
        init();
        Object.defineProperty(make._container, "offsetWidth", { value: known ? 0 : box.width });
        Object.defineProperty(make._container, "offsetHeight", { value: known ? 0 : box.height });
      };
      marker.bindTooltip(tip);
      const pos = L.DomUtil.getPosition(make._container);
      return { x: pos.x, y: pos.y, cls: make._container.className };
    };
    expect(at(true)).toEqual(at(false));
    m.remove();
    el.remove();
  });
});
