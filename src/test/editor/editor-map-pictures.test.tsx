import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import * as c from "@/editor/model/commands";
import { gridColor, readGridColor } from "@/editor/model/gridColor";
import * as l from "@/editor/model/layers";
import { buildEditorTree } from "@/editor/model/tree";
import { LayersPanel } from "@/editor/panels/LayersPanel";
import { MapSettings } from "@/editor/panels/MapSettings";
import { runCommand, testSet } from "../helpers/editorSet";

const M = "oskmark";
const map = (s: SourceSet) => c.findMap(s, M)!.map;
const order = (s: SourceSet) => l.layersInOrder(map(s)).map((x) => x.id);
const image = { src: "images/roads.png", width: 4000, height: 1000 };
const withRoads = () => runCommand(testSet(), l.addLayer(M, "roads", image));

describe("a map's pictures", () => {
  it("a new one lies on top, whole, in the middle, with its proportions", () => {
    const m = map(withRoads());
    const roads = m.layers.at(-1)!;
    expect(roads.width).toBe(m.width);
    expect(roads.width / roads.height).toBeCloseTo(4);
    expect(roads.x).toBe(0);
    expect(roads.y + roads.height / 2).toBeCloseTo(m.height / 2);
  });

  it("the order is the order the canvas and the build draw", () => {
    const up = runCommand(withRoads(), l.moveLayer(M, "roads", -1));
    expect(order(up)).toEqual(["roads", map(testSet()).layers[0].id]);
    const drawn = buildEditorTree(up, (p) => p).byId.get(M)!.map.layers;
    expect([...drawn].sort((a, b) => a.zIndex - b.zIndex).map((x) => x.id)).toEqual(order(up));
    expect(l.moveLayer(M, "roads", -1)(up)).toBe(up);
  });

  it("the last picture stays", () => {
    const set = withRoads();
    const one = runCommand(set, l.removeLayer(M, "roads"));
    expect(map(one).layers).toHaveLength(1);
    expect(() => l.removeLayer(M, map(one).layers[0].id)(one)).toThrow("at least one");
  });

  it("a better version covers the same place, so nothing on the map moves", () => {
    const set = testSet();
    const before = map(set);
    const [base] = before.layers;
    const big = { src: "images/better.png", width: before.width * 4, height: before.height * 4 };
    const after = map(runCommand(set, l.replaceLayerImage(M, base.id, big)));
    expect(after).toEqual({ ...before, layers: [{ ...base, src: big.src }] });
    const wide = { ...big, width: big.width * 1.1 };
    expect(() => l.replaceLayerImage(M, base.id, wide)(set)).toThrow("proportions");
  });

  it("a grid too fine to draw is refused", () => {
    const grid = { kind: "hex" as const, size: 0.01 };
    expect(() => c.updateMap(M, { grid })(testSet())).toThrow("at least");
  });

  it("reads the grid colours both editors write", () => {
    expect(readGridColor("rgba(255,255,255,0.08)")).toEqual({ hex: "#ffffff", alpha: 0.08 });
    const back = readGridColor(gridColor("#aabbcc", 0.4));
    expect(back.hex).toBe("#aabbcc");
    expect(back.alpha).toBeCloseTo(0.4);
  });
});

describe("the pictures panel", () => {
  const onImage = vi.fn(async () => null);
  function Harness({ seenBy = [] }: { seenBy?: string[] }) {
    const [set, setSet] = useState(withRoads);
    const [picked, setPicked] = useState<string | null>(null);
    return (
      <>
        <LayersPanel
          map={map(set)}
          seenBy={seenBy}
          isPublic={false}
          picked={picked}
          urlOf={(src) => src}
          run={(_label, command) => {
            setSet(runCommand(set, command));
            return true;
          }}
          onPick={setPicked}
          onImage={onImage}
          onDraw={() => {}}
          onSea={() => {}}
          onMark={() => {}}
          onClose={() => {}}
        />
        <output>{order(set).join(" ")}</output>
      </>
    );
  }
  const choose = () =>
    fireEvent.change(screen.getByLabelText("Picture file"), {
      target: { files: [new File(["x"], "secret.png", { type: "image/png" })] },
    });

  it("asks before a picture goes to players who see the map", async () => {
    onImage.mockClear();
    render(<Harness seenBy={["Main"]} />);
    choose();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Players of Main see this map",
    );
    fireEvent.click(screen.getByRole("button", { name: "Don't use it" }));
    expect(onImage).not.toHaveBeenCalled();
    choose();
    fireEvent.click(await screen.findByRole("button", { name: "Use it" }));
    await waitFor(() => expect(onImage).toHaveBeenCalledTimes(1));
  });

  it("uses one at once on a map nobody sees", async () => {
    onImage.mockClear();
    render(<Harness />);
    choose();
    await waitFor(() => expect(onImage).toHaveBeenCalledTimes(1));
  });

  it("reorders, and removes the picked one", () => {
    render(<Harness />);
    const base = map(testSet()).layers[0].id;
    fireEvent.click(screen.getByRole("button", { name: "Move roads.png down" }));
    expect(screen.getByRole("status").textContent).toBe(`roads ${base}`);
    fireEvent.click(screen.getByRole("button", { name: "roads.png" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove this picture" }));
    expect(screen.getByRole("status").textContent).toBe(base);
  });
});

describe("map settings", () => {
  it("turns a grid on and off without losing its settings", () => {
    let set = testSet();
    const update = (_label: string, patch: c.MapPatch) => {
      set = runCommand(set, c.updateMap(M, patch));
      return true;
    };
    const view = render(<MapSettings map={map(set)} update={update} />);
    const again = () => view.rerender(<MapSettings map={map(set)} update={update} />);
    fireEvent.click(screen.getByLabelText("Show a grid"));
    again();
    fireEvent.change(screen.getByLabelText("Cells"), { target: { value: "hex" } });
    again();
    fireEvent.click(screen.getByLabelText("Show a grid"));
    expect(map(set).grid).toMatchObject({ kind: "hex", enabled: false });
    fireEvent.click(screen.getByLabelText("East and west meet, as on a globe"));
    expect(map(set).wrapX).toBe(true);
  });
});
