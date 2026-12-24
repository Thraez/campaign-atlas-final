/** The map tools' panels (R-71), over the test world. */
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { SHOW_ALL, ViewTools } from "@/editor/canvas/ViewTools";
import * as c from "@/editor/model/commands";
import { insertWaypoint, removeWaypoint, setWaypoint } from "@/editor/model/mapEdits";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { AddMapPanel } from "@/editor/panels/AddMapPanel";
import { InsideList } from "@/editor/panels/AreaPanels";
import { FogShapeList } from "@/editor/panels/FogShapeList";
import { OnMapPanel } from "@/editor/panels/OnMapPanel";
import { PlacePicture } from "@/editor/panels/PlacePicture";
import { RoutePoints, RouteWords } from "@/editor/panels/RoutePoints";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

afterEach(cleanup);
const O = "oskmark";
const map = (s: SourceSet, id: string) => c.findMap(s, id)!.map;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("On this map", () => {
  const set = testSet();
  const go = vi.fn();
  const edit = vi.fn();
  const placeNote = vi.fn();
  const show = vi.fn();
  const open = (campaign = "") => {
    const panel = (chosen: string) => (
      <OnMapPanel
        set={set}
        notes={new Map(TEST_NOTES.map((n) => [n.id, n]))}
        map={map(set, O)}
        world="quessaly"
        unplaced={TEST_NOTES.filter((n) => n.id === "saltmeadow")}
        verdictsFor={(x) => campaignVerdicts(set, TEST_NOTES, x)}
        campaign={chosen}
        picked={null}
        onShow={show}
        onGo={go}
        onEdit={edit}
        onPlace={placeNote}
        onMark={() => {}}
        onClose={() => {}}
      />
    );
    const { rerender } = render(panel(campaign));
    return { choose: (chosen: string) => rerender(panel(chosen)) };
  };

  it("finds, jumps and opens settings", () => {
    open();
    fireEvent.change(screen.getByLabelText("Find in this list"), { target: { value: "reed" } });
    screen.getByText(/^\d of \d+$/);
    fireEvent.click(button(/^Reedmere/));
    expect(go).toHaveBeenCalledWith(expect.objectContaining({ key: "region reedmere" }));
    fireEvent.click(button("Change Reedmere"));
    expect(edit).toHaveBeenCalled();
    // Its sound has no name of its own.
    button("Change Sound of Reedmere");
    fireEvent.click(button("Clear filters"));
    button(/^Tallowford/);
  });

  it("shows what a campaign doesn't get", () => {
    open();
    choose("Show", "region");
    choose("Who sees it", "hidden main");
    button(/^The Murkwater/);
    button(/^Heron Flats/);
    expect(screen.queryByRole("button", { name: /^Reedmere/ })).toBeNull();
  });

  it("ticks hidden pins, and asks to show exactly those to one campaign (R-93)", () => {
    open();
    // Seen by every campaign, or not a pin: nothing to tick.
    const boxes = screen.getAllByRole("checkbox").map((b) => b.getAttribute("aria-label"));
    expect(boxes).toEqual([
      expect.stringContaining("haskel-thimbleby"),
      expect.stringContaining("marra-quillon"),
      expect.stringContaining("mossbeck-well"),
    ]);
    expect(screen.queryByRole("button", { name: /^Show to/ })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /marra-quillon/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /mossbeck-well/ }));
    // Out of sight by a filter, still ticked and counted.
    fireEvent.change(screen.getByLabelText("Find in this list"), { target: { value: "marra" } });
    screen.getByText("2 ticked");
    fireEvent.click(button("Show to Lantern Road…"));
    const pins = map(set, O).pins!;
    expect(show).toHaveBeenCalledWith([pins[1], pins[2]], "main", expect.any(Function));
    fireEvent.click(button("Untick all"));
    expect(screen.queryByRole("button", { name: /^Show to/ })).toBeNull();
  });

  it("drops the ticks when another campaign is chosen (R-93)", () => {
    const { choose } = open("main");
    fireEvent.click(screen.getByRole("checkbox", { name: /marra-quillon/ }));
    button("Show to Lantern Road…");
    choose("sandbox");
    expect(screen.queryByText(/ticked$/)).toBeNull();
    choose("main");
    expect(screen.queryByText(/ticked$/)).toBeNull();
  });

  it("lists the notes on no map, ready to place", () => {
    open();
    fireEvent.click(button("Notes on no map"));
    fireEvent.click(button(/^saltmeadow/));
    expect(placeNote).toHaveBeenCalledWith("saltmeadow");
  });
});

it("a route's points: stop at a pin, add one, remove one", () => {
  function Harness() {
    const [set, setSet] = useState(testSet);
    const m = map(set, "quessaly-world");
    const run = (x: c.Command) => setSet(runCommand(set, x));
    const route = m.routes![0];
    return (
      <>
        <RoutePoints
          map={m}
          route={route}
          pinName={(i) => m.pins![i].note}
          edits={{
            set: (id, i, w) => run(setWaypoint(m.id, id, i, w)),
            insert: (id, i, w) => run(insertWaypoint(m.id, id, i, w)),
            remove: (id, i) => run(removeWaypoint(m.id, id, i)),
          }}
        />
        <output>{JSON.stringify(route.waypoints)}</output>
      </>
    );
  }
  render(<Harness />);
  const now = () => JSON.parse(screen.getByRole("status").textContent!);
  choose("Start: where it stops", "the-lantern-arch");
  expect(now()[0]).toEqual({ entityId: "the-lantern-arch" });
  screen.getByText("3 points, 1 of them a stop");
  // Letting go leaves the point where the pin is.
  choose("Start: where it stops", "");
  expect(now()[0]).toEqual([150, 345]);
  fireEvent.click(button("Add a point after Start"));
  expect(now()).toHaveLength(4);
  fireEvent.click(button("Remove Point 2"));
  expect(now()).toHaveLength(3);
});

it("a route's notes say who can read them, also when the files are public", () => {
  const { rerender } = render(<RouteWords value="" isPublic onCommit={() => true} />);
  screen.getByText(/anyone can read them, DM only notes too/);
  expect(screen.queryByText(/only you/i)).toBeNull();
  rerender(<RouteWords value="" isPublic={false} onCommit={() => true} />);
  screen.getByText("This is never put on the players' site.");
});

describe("what an area hides", () => {
  const hidden = (hides: boolean) =>
    hides ? [campaignVerdicts(testSet(), TEST_NOTES, "main")] : [];
  const list = (id: string, hides: boolean) => {
    const set = testSet();
    const m = map(set, O);
    const area = m.regions!.find((r) => r.id === id)!;
    render(<InsideList set={set} notes={new Map()} map={m} area={area} hides={hidden(hides)} />);
    return screen.queryByRole("list")?.textContent ?? "";
  };

  it("has the sounds in it, and the one that follows it", () => {
    expect(list("the-murkwater", true)).toContain("Frog Chorus (sound)");
    cleanup();
    expect(list("reedmere", true)).toContain("(sound)");
  });

  it("says that the picture stays as it is, also for an empty area, but only when it hides", () => {
    const m = map(testSet(), O);
    const empty = { points: [[1, 1], [2, 1], [2, 2]] as [number, number][] }; // prettier-ignore
    const show = (hides: boolean) => (
      <InsideList set={testSet()} notes={new Map()} map={m} area={empty} hides={hidden(hides)} />
    );
    const { rerender } = render(show(true));
    screen.getByText(/map picture itself does not change/);
    rerender(show(false));
    expect(screen.queryByText(/map picture itself does not change/)).toBeNull();
  });
});

it("a fog shape is taken away on its own", () => {
  const set = testSet();
  const run = vi.fn((_label: string, command: c.Command) => !!runCommand(set, command));
  const mark = vi.fn();
  render(
    <FogShapeList
      map={map(set, O)}
      fog={set.campaigns.get("sandbox")!.maps[O]}
      campaign="sandbox"
      pinName={(i) => `pin ${i}`}
      run={run}
      onMark={mark}
      onLook={() => {}}
    />,
  );
  const [row] = screen.getAllByRole("listitem");
  fireEvent.mouseEnter(row);
  expect(mark).toHaveBeenCalledWith(expect.objectContaining({ list: "reveals" }));
  fireEvent.click(within(row).getByRole("button", { name: /^Put fog back: Revealed: pin 1/ }));
  expect(run).toHaveReturnedWith(true);
});

it("a picture is nudged by arrows and sized by steps", () => {
  const m = map(testSet(), O);
  const onPlace = vi.fn(() => true);
  render(<PlacePicture map={m} layer={m.layers[0]} url="x" onPlace={onPlace} />);
  fireEvent.click(button("Nudge left"));
  expect(onPlace).toHaveBeenLastCalledWith({ x: -1, y: 0 });
  fireEvent.keyDown(button("Nudge left"), { key: "ArrowDown", shiftKey: true });
  expect(onPlace).toHaveBeenLastCalledWith({ x: 0, y: 10 });
  fireEvent.click(button("A little larger"));
  expect(onPlace).toHaveBeenLastCalledWith(expect.objectContaining({ width: 630 }));
});

describe("Add map", () => {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL() {} })); // prettier-ignore
  const png = (name: string) => new File(["x"], name, { type: "image/png" });
  const pick = (...files: File[]) =>
    fireEvent.change(screen.getByLabelText("Map image"), { target: { files } });
  const add = vi.fn(async () => null);
  const open = () =>
    render(
      <AddMapPanel set={testSet()} here={O} isPublic={false} onAdd={add} onClose={() => {}} />,
    );

  it("takes several, each with its own name, and one can be left out", async () => {
    open();
    pick(png("old-mill.png"), png("cave.png"), png("tower.png"));
    fireEvent.click(button("Leave out cave.png"));
    choose("Name of tower.png", "The Tower");
    fireEvent.click(button("Add 2 maps"));
    await waitFor(() => expect(add).toHaveBeenCalled());
    const [request] = add.mock.lastCall as unknown as [{ maps: { name: string }[] }];
    expect(request.maps.map((x) => x.name)).toEqual(["Old mill", "The Tower"]);
  });

  it("asks how large to draw an SVG, and refuses other files", () => {
    open();
    pick(new File(["x"], "notes.txt", { type: "text/plain" }));
    expect(screen.getByRole("alert").textContent).toContain("notes.txt");
    pick(new File(["<svg/>"], "isle.svg", { type: "image/svg+xml" }));
    expect(screen.getByLabelText<HTMLInputElement>(/Longest side/).value).toBe("4096");
  });
});

it("what is not shown is said on the button", () => {
  const show = { ...SHOW_ALL, off: new Set(["areas"] as const) };
  const ruler = vi.fn();
  render(<ViewTools ruler={false} view={show} onRuler={ruler} onView={() => {}} />);
  button("Areas off");
  fireEvent.click(button("Ruler"));
  expect(ruler).toHaveBeenCalled();
});
