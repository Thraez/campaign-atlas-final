/** R-87: pins and lines can be placed without a mouse, on the real Leaflet map. */
import { cleanup, fireEvent, render } from "@testing-library/react";
import L from "leaflet";
import { MapContainer } from "react-leaflet";
import { afterEach, expect, it, vi } from "vitest";
import { ClickLayer, DrawPointsLayer } from "@/editor/canvas/ToolLayers";

const say = vi.hoisted(() => vi.fn());
vi.mock("@/editor/shell/say", () => ({ say }));
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
afterEach(cleanup);

const size = { width: 200, height: 100 };
const on = (layer: React.ReactNode, center: [number, number]) => {
  render(
    <MapContainer crs={L.CRS.Simple} center={center} zoom={0}>
      {layer}
    </MapContainer>,
  );
  return document.querySelector<HTMLElement>(".leaflet-container")!;
};

it("Enter places a pin at the cross in the middle, and not beside the map", () => {
  const onPick = vi.fn();
  const map = on(<ClickLayer size={size} onPick={onPick} />, [70, 40]);
  expect(map.querySelector(".editor-cross")).not.toBeNull();
  fireEvent.keyDown(map, { key: "Enter" });
  expect(onPick).toHaveBeenCalledExactlyOnceWith([40, 30]);
  cleanup();
  const off = on(<ClickLayer size={size} onPick={onPick} />, [70, 400]);
  fireEvent.keyDown(off, { key: "Enter" });
  expect(onPick).toHaveBeenCalledTimes(1);
});

it("Space adds a point to a line", () => {
  const onPoints = vi.fn();
  const map = on(
    <DrawPointsLayer size={size} points={[[1, 2]]} onPoints={onPoints} onFinish={() => {}} />,
    [70, 40],
  );
  fireEvent.keyDown(map, { key: " " });
  expect(onPoints).toHaveBeenCalledExactlyOnceWith([
    [1, 2],
    [40, 30],
  ]);
});

it("Enter with nothing to finish yet says that Space adds a point (R-130)", () => {
  const draw = (points: [number, number][], closed: boolean) => {
    cleanup();
    say.mockClear();
    const map = on(
      <DrawPointsLayer
        size={size}
        points={points}
        closed={closed}
        onPoints={() => {}}
        onFinish={() => {}}
      />,
      [70, 40],
    );
    fireEvent.keyDown(map, { key: "Enter" });
    return say.mock.calls.map(([words]) => words);
  };
  const said = (from: number) => [
    `Space puts a point at the cross. Enter finishes, from ${from} points on.`,
  ];
  const [a, b, c]: [number, number][] = [[1, 2], [30, 4], [5, 60]]; // prettier-ignore
  expect(draw([a, b], true)).toEqual(said(3));
  expect(draw([a, b, c], true)).toEqual([]);
  expect(draw([a], false)).toEqual(said(2));
  expect(draw([a, b], false)).toEqual([]);
});
