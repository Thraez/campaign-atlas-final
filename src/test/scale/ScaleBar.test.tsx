import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NO_SCALE } from "@/atlas/map/geometry";

const fake = {
  getSize: () => ({ x: 800, y: 600 }),
  containerPointToLatLng: ([x, y]: [number, number]) => ({ lng: x, lat: y }),
  on: vi.fn(),
  off: vi.fn(),
};
vi.mock("react-leaflet", () => ({ useMap: () => fake }));
const { ScaleBarController } = await import("@/atlas/scale/ScaleBar");

afterEach(cleanup);

it("draws no scale bar on a map with no scale (R-79: it read in pixels)", () => {
  const onChange = vi.fn();
  render(<ScaleBarController scale={NO_SCALE} onChange={onChange} />);
  expect(onChange.mock.calls).toEqual([[null]]);
});

it("measures along the screen on a view that lies turned", () => {
  const onChange = vi.fn();
  const scale = { unitsPerPixel: 1, unitLabel: "mi" };
  const straight = fake.containerPointToLatLng;
  fake.containerPointToLatLng = ([x, y]) => ({ lng: y, lat: x });
  render(<ScaleBarController scale={scale} onChange={onChange} />);
  fake.containerPointToLatLng = straight;
  expect(onChange).toHaveBeenCalledWith({ barWidth: 100, label: "100 mi" });
});

it("stays right in the view of another map, whose pixels are larger or smaller (R-123)", () => {
  const onChange = vi.fn();
  const scale = { unitsPerPixel: 1, unitLabel: "mi" };
  render(<ScaleBarController scale={scale} pxPerView={10} onChange={onChange} />);
  expect(onChange).toHaveBeenCalledWith({ barWidth: 100, label: "1000 mi" });
});

it("draws one on a map with a scale", () => {
  const onChange = vi.fn();
  render(<ScaleBarController scale={{ unitsPerPixel: 1, unitLabel: "mi" }} onChange={onChange} />);
  expect(onChange).toHaveBeenCalledWith({ barWidth: 100, label: "100 mi" });
});
