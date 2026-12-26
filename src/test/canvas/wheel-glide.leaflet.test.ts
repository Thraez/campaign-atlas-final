// @vitest-environment jsdom
/** R-123 on a real Leaflet map: the wheel as one movement, and a map that lies turned. */
import L from "leaflet";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { turnedCRS } from "@/atlas/canvas/ViewTurn";
import { WheelGlide, type WheelGlideHooks } from "@/atlas/canvas/wheelGlide";

// Leaflet takes a page without transforms (jsdom) for one that only has whole zoom levels.
(L.Browser as { any3d: boolean }).any3d = true;

let map: L.Map;
let glide: WheelGlide;
let log: string[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  const el = document.createElement("div");
  Object.defineProperties(el, { clientWidth: { value: 1000 }, clientHeight: { value: 600 } });
  map = L.map(el, {
    crs: turnedCRS(0),
    zoomSnap: 0,
    minZoom: -5,
    maxZoom: 5,
    zoomAnimation: false,
  });
  map.setView([300, 400], 0);
  log = [];
  map.on("zoomstart zoomend", (e) => log.push(e.type));
});
afterEach(() => {
  glide?.destroy();
  map.remove();
  vi.useRealTimers();
});
const start = (hooks?: WheelGlideHooks) => (glide = new WheelGlide(map, hooks));
const AT = new L.Point(830, 120);
const under = () => map.containerPointToLatLng(AT);
const expectNear = (a: L.LatLng, b: L.LatLng) => {
  expect(a.lat).toBeCloseTo(b.lat, 0);
  expect(a.lng).toBeCloseTo(b.lng, 0);
};

it("notches run into one zoom about the pointer, as far as all of them together", () => {
  start();
  const ground = under();
  glide.add(1, AT);
  vi.advanceTimersByTime(60);
  expect(map.getZoom()).toBeGreaterThan(0);
  expect(map.getZoom()).toBeLessThan(1);
  glide.add(0.5, AT);
  vi.advanceTimersByTime(2000);
  expect(map.getZoom()).toBeCloseTo(1.5, 6);
  expectNear(under(), ground);
  expect(log).toEqual(["zoomstart", "zoomend"]);
});

it("turning the wheel back goes back at once, without what was left", () => {
  start();
  glide.add(2, AT);
  vi.advanceTimersByTime(50);
  const from = map.getZoom();
  glide.add(-1, AT);
  vi.advanceTimersByTime(2000);
  expect(map.getZoom()).toBeCloseTo(from - 1, 6);
});

it("a handoff on the way ends that zoom, and what is left goes on in the new view", () => {
  let over = false;
  const resumed = vi.fn();
  start({ crossed: () => !over && map.getZoom() > 0.8, resumed });
  map.on("zoomend", () => {
    if (over) return;
    over = true;
    // What the canvas does: another map's pixels, three levels off.
    map.setView(map.getCenter(), map.getZoom() - 3, { animate: false });
  });
  glide.add(2, AT);
  vi.advanceTimersByTime(3000);
  expect(over).toBe(true);
  expect(resumed).toHaveBeenCalledOnce();
  expect(map.getZoom()).toBeCloseTo(-1, 6);
});

it("a press stops it where it is, and it ends properly", () => {
  start();
  glide.add(2, AT);
  vi.advanceTimersByTime(60);
  map.getContainer().dispatchEvent(new Event("pointerdown"));
  const at = map.getZoom();
  vi.advanceTimersByTime(2000);
  expect(map.getZoom()).toBe(at);
  expect(log).toEqual(["zoomstart", "zoomend"]);
});

it("a turned map lies turned clockwise, and gives back the point it was given", () => {
  const crs = turnedCRS(90);
  const o = crs.latLngToPoint(L.latLng(0, 0), 0);
  const east = crs.latLngToPoint(L.latLng(0, 10), 0).subtract(o);
  // East, turned a quarter clockwise, points down the screen.
  expect(east.x).toBeCloseTo(0);
  expect(east.y).toBeCloseTo(10);
  const back = turnedCRS(20).pointToLatLng(turnedCRS(20).latLngToPoint(L.latLng(7, 31), 2), 2);
  expect(back.lat).toBeCloseTo(7);
  expect(back.lng).toBeCloseTo(31);
});
