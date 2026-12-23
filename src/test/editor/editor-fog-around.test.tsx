import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as c from "@/editor/model/commands";
import { shapeAround, type FogTarget } from "@/editor/model/fogAround";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { FogAtOnce } from "@/editor/panels/FogAtOnce";
import { runCommand, testSet, TEST_NOTES } from "../helpers/editorSet";

const M = "quessaly-world";
const map = c.findMap(testSet(), M)!.map;
const fogged = runCommand(
  runCommand(testSet(), c.setMapState("main", M, "fogged")),
  c.paintFog(
    "main",
    M,
    [
      [
        [0, 0],
        [map.width, 0],
        [map.width, map.height],
        [0, map.height],
      ],
    ],
    "cover",
  ),
);
const sees = (target: FogTarget, radius: number) => {
  const set = runCommand(fogged, c.paintFog("main", M, shapeAround(map, target, radius), "reveal"));
  return campaignVerdicts(set, TEST_NOTES, "main");
};

describe("revealing at once", () => {
  it("shows the thing revealed, by the build's own rules", () => {
    const before = campaignVerdicts(fogged, TEST_NOTES, "main");
    expect(before.pin(M, 0)).toMatch(/fog/);
    expect(before.region(M, "saltmeadow")).toMatch(/fog/);
    expect(before.route(M, "gull-road")).toMatch(/fog/);
    expect(sees({ kind: "pin", index: 0 }, 10).pin(M, 0)).toBeNull();
    expect(sees({ kind: "region", id: "saltmeadow" }, 10).region(M, "saltmeadow")).toBeNull();
    const route = sees({ kind: "route", id: "gull-road" }, 10);
    expect(route.route(M, "gull-road")).toBeNull();
    expect(route.region(M, "saltmeadow")).not.toBeNull();
  });

  it("paints what is chosen", () => {
    const onPaint = vi.fn();
    render(
      <FogAtOnce map={map} pinName={(i) => `Pin ${i}`} how="cover" radius={8} onPaint={onPaint} />,
    );
    fireEvent.change(screen.getByLabelText("What"), { target: { value: "pin 0" } });
    fireEvent.click(screen.getByRole("button", { name: "Cover it" }));
    expect(onPaint).toHaveBeenCalledWith(shapeAround(map, { kind: "pin", index: 0 }, 8));
  });
});
