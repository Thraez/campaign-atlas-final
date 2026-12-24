import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as c from "@/editor/model/commands";
import { shapeAround, type FogTarget } from "@/editor/model/fogAround";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { FogAtOnce } from "@/editor/panels/FogAtOnce";
import { FogPanel } from "@/editor/panels/FogPanel";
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

describe("fog on a map the players don't get", () => {
  const panel = (unseen: string | null, set = fogged) => {
    const no = () => true;
    return render(
      <FogPanel
        map={map}
        campaigns={[{ id: "main", name: "Lantern Road" }]}
        campaign={set.campaigns.get("main")}
        unseen={unseen}
        tool={{ how: "reveal", by: "brush", radius: 8 }}
        points={0}
        underFog={[]}
        stillFound={null}
        isPublic={false}
        pinName={String}
        run={no}
        onMark={no}
        onLook={no}
        onPaint={no}
        onCampaign={no}
        onState={no}
        onTool={no}
        onEdge={no}
        onCoverAll={no}
        onFinish={no}
        onNewCampaign={no}
        onClose={no}
      />,
    );
  };

  it("says so, and why, above what is revealed", () => {
    panel("It is marked DM only for this campaign.");
    expect(screen.getByText(/Players don't get this map yet/).textContent).toContain("DM only");
  });

  it("says nothing of a map they do get", () => {
    panel(null);
    expect(screen.queryByText(/Players don't get this map/)).toBeNull();
  });

  it("does not also say they see all of it, when the map has no fog", () => {
    const open = runCommand(testSet(), c.setMapState("main", M, "open"));
    const { unmount } = panel("It is marked DM only for this campaign.", open);
    expect(screen.queryByText(/The players see the whole map/)).toBeNull();
    expect(screen.getByText(/Once they get this map, they see all of it/)).toBeTruthy();
    unmount();
    panel(null, open);
    expect(screen.getByText(/The players see the whole map/)).toBeTruthy();
  });
});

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
