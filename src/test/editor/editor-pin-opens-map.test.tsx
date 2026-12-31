/** A pin that opens a map, for the DM (R-83): the field, and what keeps it pointing at a real map. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { addMapAtPin, type NewMapImage } from "@/editor/model/addMaps";
import * as c from "@/editor/model/commands";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { AddMapPanel } from "@/editor/panels/AddMapPanel";
import { AlignPanel } from "@/editor/panels/AlignPanel";
import { PinOpensMap } from "@/editor/panels/PinOpensMap";
import { EditorStore } from "@/editor/store";
import { uploadMaps, type AddMapsRequest } from "@/editor/uploadMaps";
import { editorServer } from "../helpers/editorServer";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

afterEach(cleanup);
const Q = "quessaly-world";
const pin = (s: SourceSet) => c.findMap(s, Q)!.map.pins![0];
/** The first pin, as the panel opens on it. */
const at = (s: SourceSet) => ({ pin: pin(s), was: c.findMap(s, Q)!.map.pins! });

function open(set: SourceSet) {
  const onChange = vi.fn();
  const onOpen = vi.fn();
  const onAdd = vi.fn();
  render(
    <PinOpensMap
      set={set}
      map={c.findMap(set, Q)!.map}
      index={0}
      pin={pin(set)}
      verdictsFor={(x) => campaignVerdicts(set, TEST_NOTES, x)}
      onChange={onChange}
      onOpen={onOpen}
      onAdd={onAdd}
      planMap={() => ({ why: "Not asked here." })}
      onShowMap={vi.fn()}
    />,
  );
  return {
    onChange,
    onOpen,
    onAdd,
    field: screen.queryByLabelText<HTMLSelectElement>("Opens a map")!,
  };
}

describe("the map a pin opens", () => {
  it("is set and cleared, and must be another map that is there", () => {
    const set = testSet();
    const to = runCommand(set, c.setPinOpens(Q, 0, "hookhaven"));
    expect(pin(to).opensMap).toBe("hookhaven");
    expect(pin(runCommand(to, c.setPinOpens(Q, 0, undefined)))).not.toHaveProperty("opensMap");
    expect(() => c.setPinOpens(Q, 0, Q)(set)).toThrow(/on that map already/);
    expect(() => c.setPinOpens(Q, 0, "nowhere")(set)).toThrow(/gone/);
  });

  it("stays when the pin is moved, named or given a look", () => {
    let set = testSet();
    set = runCommand(set, c.movePin(Q, 0, [10, 20]));
    set = runCommand(set, c.setPinLabel(Q, 0, "The arch"));
    set = runCommand(set, c.setPinStyle(Q, 0, { shape: "star" }));
    expect(pin(set)).toMatchObject({ opensMap: "brindlecross", label: "The arch" });
  });

  it.each([
    ["the map itself", "brindlecross", "brindlecross"],
    ["the map it sits in", "oskmark", "brindlecross"],
    ["a map of another world", "skerrow-isles", "hookhaven"],
  ])("goes when %s is deleted, so the atlas can be saved", (_what, gone, target) => {
    const set = runCommand(testSet(), c.setPinOpens(Q, 0, target));
    // runCommand checks the result as the store does.
    const after = runCommand(set, c.deleteMap(gone));
    expect(pin(after)).toMatchObject({ note: "the-lantern-arch", x: 150, y: 345 });
    expect(pin(after)).not.toHaveProperty("opensMap");
  });

  it("the field lists every other map and says who gets a plain pin", () => {
    const { field, onChange, onOpen } = open(testSet());
    expect(field.value).toBe("brindlecross");
    const names = [...field.options].map((o) => o.textContent);
    expect(names).toContain("Hookhaven (The Skerrow Isles)");
    expect(names[0]).toBe("No map");
    expect([...field.options].map((o) => o.value)).not.toContain(Q);
    screen.getByText(/^Sandbox doesn't get Brindlecross yet\./);
    fireEvent.change(field, { target: { value: "oskmark" } });
    fireEvent.change(field, { target: { value: "" } });
    expect(onChange.mock.calls).toEqual([["oskmark"], [undefined]]);
    fireEvent.click(screen.getByRole("button", { name: "Go to Brindlecross" }));
    expect(onOpen).toHaveBeenCalledWith("brindlecross");
  });

  it("says nothing of campaigns when all of them get the map", () => {
    open(runCommand(testSet(), c.setPinOpens(Q, 0, "oskmark")));
    expect(screen.queryByText(/plain pin/)).toBeNull();
  });
});

describe("a new map of the place a pin marks (R-125)", () => {
  const NO = { unitsPerPixel: 1, unitLabel: "px" };
  const town = (width = 1200, height = 900): NewMapImage => ({ id: "town", name: "Town", image: { src: "images/town.png", width, height }, scale: NO }); // prettier-ignore
  const free = () => runCommand(testSet(), c.setPinOpens(Q, 0, undefined));

  it("is offered on a pin that opens none, also when there is no other map", () => {
    open(testSet());
    expect(screen.queryByRole("button", { name: /^Add a map of this place/ })).toBeNull();
    cleanup();
    const { onAdd } = open(free());
    fireEvent.click(screen.getByRole("button", { name: "Add a map of this place…" }));
    expect(onAdd).toHaveBeenCalledOnce();
    cleanup();
    let alone = free();
    for (const id of ["oskmark", "skerrow-isles"]) alone = runCommand(alone, c.deleteMap(id));
    for (const { map } of c.allMaps(alone)) if (map.id !== Q) alone = runCommand(alone, c.deleteMap(map.id)); // prettier-ignore
    expect(c.allMaps(alone)).toHaveLength(1);
    expect(open(alone).field).toBeNull();
    screen.getByRole("button", { name: "Add a map of this place…" });
  });

  it("lies at the pin, hidden, and the pin opens it; also at the map's corner", () => {
    const set = free();
    const made = runCommand(set, addMapAtPin(town(), Q, at(set)));
    const { x, y } = pin(set);
    const map = c.findMap(made, "town")!.map;
    // Its shorter side is 90 of the parent's pixels.
    expect(map).toMatchObject({ parent: Q, visibility: "dm", layers: [{ blend: { into: "land" } }] }); // prettier-ignore
    expect(map.frame).toEqual({ x: x - 60, y: y - 45, width: 120, height: 90, rotation: 0 });
    expect(map.enterZoom).toBe(c.defaultEnterZoom(map.frame!));
    expect(pin(made).opensMap).toBe("town");

    const corner = runCommand(set, c.movePin(Q, 0, [0, 0]));
    const there = c.findMap(runCommand(corner, addMapAtPin(town(), Q, at(corner))), "town")!.map;
    expect(there.frame).toMatchObject({ x: -60, y: -45 });
    // A long one is at most a third of the parent (600 x 400).
    const long = c.findMap(runCommand(set, addMapAtPin(town(4000, 400), Q, at(set))), "town")!.map;
    expect(long.frame).toMatchObject({ width: 200, height: 20 });
  });

  it("finds the pin again when it moved or its place in the list changed, and not when it is gone", () => {
    const set = runCommand(free(), c.addPin(Q, "the-lantern-arch", [9, 9]));
    const was = c.findMap(set, Q)!.map.pins!;
    const add = addMapAtPin(town(), Q, { pin: was[0], was });
    const moved = runCommand(runCommand(set, c.movePin(Q, 0, [200, 100])), add);
    expect(c.findMap(moved, "town")!.map.frame).toMatchObject({ x: 140, y: 55 });
    const last = addMapAtPin(town(), Q, { pin: was.at(-1)!, was });
    const shorter = c.findMap(runCommand(runCommand(set, c.deletePin(Q, 0)), last), Q)!.map.pins!;
    expect(shorter.at(-1)).toMatchObject({ x: 9, opensMap: "town" });
    // The other pin of the same note is not this one.
    expect(() => add(runCommand(set, c.deletePin(Q, 0)))).toThrow("The pin is gone");
    expect(() => add(testSet())).toThrow(/gone|opens another/);
    // Nor when that other one has moved meanwhile: nothing says which of the two it was.
    const both = runCommand(
      runCommand(set, c.deletePin(Q, 0)),
      c.movePin(Q, was.length - 2, [50, 60]),
    );
    expect(() => add(both)).toThrow("The pin is gone");
  });

  it("is one step, taken back whole; with the pin deleted meanwhile nothing is added", async () => {
    const server = editorServer();
    const discarded = vi.spyOn(server.api, "trash").mockResolvedValue();
    const store = new EditorStore(server.api, async () => "img");
    await store.load();
    const now = () => {
      const s = store.getState();
      if (s.status !== "ready") throw new Error("not ready");
      return s;
    };
    store.run("Free the pin", c.setPinOpens(Q, 0, undefined));
    const before = now().set;
    const request = (place = at(now().set)): AddMapsRequest => ({
      maps: [{ file: new File(["x"], "town.png", { type: "image/png" }), name: "Town" }],
      scaleFor: () => NO,
      where: { kind: "inside", parent: Q, place },
    });
    expect(await uploadMaps(store, request(), undefined)).toMatchObject({ ids: ["town"] });
    expect(pin(now().set).opensMap).toBe("town");
    await store.undo();
    expect(now().set.worlds).toEqual(before.worlds);

    // Moved after the panel opened on it, before the picture was chosen.
    const opened = at(now().set);
    store.run("Move pin", c.movePin(Q, 0, [200, 100]));
    expect(await uploadMaps(store, request(opened), undefined)).toMatchObject({ ids: ["town"] });
    expect(pin(now().set)).toMatchObject({ x: 200, y: 100, opensMap: "town" });
    await store.undo();

    const adding = uploadMaps(store, request(), undefined);
    store.run("Delete pin", c.deletePin(Q, 0));
    const maps = c.allMaps(now().set).length;
    expect(await adding).toEqual({ problem: "The pin is gone, so no map was added." });
    expect(c.allMaps(now().set)).toHaveLength(maps);
    expect(discarded).toHaveBeenCalled();
    await store.flush();
    await server.close();
  });

  it("the panel has its name and place already, and takes one picture", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} })); // prettier-ignore
    const set = free();
    const onAdd = vi.fn(async (_r: AddMapsRequest) => null);
    const place = { ...at(set), name: "The Lantern Arch" };
    render(<AddMapPanel set={set} here={Q} place={place} isPublic={false} onAdd={onAdd} onClose={() => {}} />); // prettier-ignore
    expect(screen.queryByLabelText("Where does it go?")).toBeNull();
    const file = (name: string) => new File(["x"], name, { type: "image/png" });
    const choose = (...files: File[]) => fireEvent.change(screen.getByLabelText("Map image"), { target: { files } }); // prettier-ignore
    choose(file("a.png"), file("b.png"));
    screen.getByText("Choose one image for this place.");
    choose(file("export_final2.png"));
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("The Lantern Arch");
    fireEvent.click(screen.getByRole("button", { name: "Add map" }));
    await vi.waitFor(() => expect(onAdd).toHaveBeenCalled());
    expect(onAdd.mock.calls[0][0]).toMatchObject({
      maps: [{ name: "The Lantern Arch" }],
      where: { kind: "inside", parent: Q, place: at(set) },
    });
  });

  it("its width by the map round it is offered while it is placed, and written only when used", () => {
    const set = runCommand(free(), c.updateMap(Q, { scale: { unitsPerPixel: 0.1034, unitLabel: "mi" } })); // prettier-ignore
    const made = runCommand(set, addMapAtPin(town(), Q, at(set)));
    const [map, parent] = [c.findMap(made, "town")!.map, c.findMap(made, Q)!.map];
    const onScale = vi.fn(() => true);
    const none = () => true;
    const panel = (m: typeof map, on: typeof parent | null) => {
      cleanup();
      render(<AlignPanel map={m} parent={on} rect={map.frame!} stacking={{ over: [], under: [] }} mode="drag" matchStep={0} opacity={1} onMode={none} onOpacity={none} onRect={none} onEnterZoom={none} onNameSide={none} onScale={onScale} onStack={none} onDone={none} />); // prettier-ignore
      return screen.queryByRole("button", { name: "Use it" });
    };
    fireEvent.click(panel(map, parent)!);
    screen.getByText("About 12 mi wide by the map round it.");
    expect(onScale).toHaveBeenCalledWith({ unitsPerPixel: 12 / 1200, unitLabel: "mi" });
    // It has a width, the map round it has none, or it lies on the ocean.
    expect(panel({ ...map, scale: { unitsPerPixel: 2, unitLabel: "ft" } }, parent)).toBeNull();
    expect(panel(map, { ...parent, scale: NO })).toBeNull();
    expect(panel(map, null)).toBeNull();
  });

  it("its name can be put at a side of it, or over it again, never on the ocean", () => {
    const made = runCommand(free(), addMapAtPin(town(), Q, at(free())));
    const [map, parent] = [c.findMap(made, "town")!.map, c.findMap(made, Q)!.map];
    const onNameSide = vi.fn(() => true);
    const none = () => true;
    const field = (m: typeof map, on: typeof parent | null) => {
      cleanup();
      render(<AlignPanel map={m} parent={on} rect={map.frame!} stacking={{ over: [], under: [] }} mode="drag" matchStep={0} opacity={1} onMode={none} onOpacity={none} onRect={none} onEnterZoom={none} onNameSide={onNameSide} onScale={none} onStack={none} onDone={none} />); // prettier-ignore
      return screen.queryByLabelText<HTMLSelectElement>(/^Where its name stands on/);
    };
    const over = field(map, parent)!;
    expect(over.selectedOptions[0].text).toBe("Over its middle");
    fireEvent.change(over, { target: { value: "below" } });
    expect(onNameSide).toHaveBeenLastCalledWith("below");
    const below = field({ ...map, nameSide: "below" }, parent)!;
    expect(below.selectedOptions[0].text).toBe("Below it");
    fireEvent.change(below, { target: { value: "over" } });
    expect(onNameSide).toHaveBeenLastCalledWith(undefined);
    expect(field(map, null)).toBeNull();
  });

  it("a place that is small on the map round it gets a hint, never one on the ocean", () => {
    const made = runCommand(free(), addMapAtPin(town(), Q, at(free())));
    const [map, parent] = [c.findMap(made, "town")!.map, c.findMap(made, Q)!.map];
    const none = () => true;
    const hint = (height: number, on: typeof parent | null) => {
      cleanup();
      const rect = { ...map.frame!, width: height * 2, height };
      render(<AlignPanel map={map} parent={on} rect={rect} stacking={{ over: [], under: [] }} mode="drag" matchStep={0} opacity={1} onMode={none} onOpacity={none} onRect={none} onEnterZoom={none} onNameSide={none} onScale={none} onStack={none} onDone={none} />); // prettier-ignore
      return screen.queryByText(/a map of the region between it and/)?.textContent ?? null;
    };
    expect(hint(56, parent)).toBeNull();
    expect(hint(20, parent)).toContain(`Small: ${parent.name} is blurred`);
    expect(hint(5, parent)).toContain("Very small: players can hardly find it");
    expect(hint(5, null)).toBeNull();
  });
});
