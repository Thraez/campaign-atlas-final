/** R-122: blending a picture into the sea in the editor: what is saved, and what the preview shows. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import yaml from "js-yaml";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlendV2 } from "@/atlas/content/schemaV2";
import { blendApi, type BlendApi, type SeaRequest } from "@/editor/blend/api";
import { BlendPanel } from "@/editor/blend/BlendPanel";
import { BlendPreviews, type WantedPicture } from "@/editor/blend/previews";
import { SeaPanel } from "@/editor/blend/SeaPanel";
import { BlendContext, useBlend, type BlendTools } from "@/editor/blend/useBlend";
import {
  blendIntoSea,
  fadeIntoMap,
  hasBlended,
  hasFlowing,
  keepIn,
  leaveOut,
  seaClicks,
  showSea,
  usualBlend,
  leftOutShapes,
  newerSea,
  setBlend,
} from "@/editor/model/blend";
import { addMap, findMap, moveToOcean, nestMap } from "@/editor/model/commands";
import { buildEditorTree, drawnLayers } from "@/editor/model/tree";
import { EditorStore } from "@/editor/store";
import { editorServer } from "../helpers/editorServer";
import { runCommand, testSet } from "../helpers/editorSet";

const MAP = "quessaly-world";
const YAML = "quessaly/_atlas/world.yaml";
const layerIn = (set: ReturnType<typeof testSet>) => findMap(set, MAP)!.map.layers[0];

/** As an atlas saved before engine 2 has it. */
const setFirst: Parameters<EditorStore["run"]>[1] = (set) =>
  setBlend(MAP, "base", { engine: 1, trim: 0.1, fade: 0.2 } as BlendV2)(
    blendIntoSea(MAP, "base", true)(set),
  );

describe("the switch and the sliders", () => {
  let server: ReturnType<typeof editorServer>;
  let store: EditorStore;
  const tryPicture = vi.fn();
  const trySea = vi.fn();
  const tools: BlendTools = {
    tryPicture,
    trySea,
    picture: () => undefined,
    seaColor: "#223344",
    seaProblem: undefined,
    retry: () => {},
  };
  const onSea = vi.fn();
  beforeEach(async () => {
    onSea.mockClear();
    server = editorServer();
    store = new EditorStore(server.api, async () => "img");
    await store.load();
    const run = (label: string, c: Parameters<EditorStore["run"]>[1]) => store.run(label, c) === null; // prettier-ignore
    function Page() {
      const s = useSyncExternalStore(store.subscribe, store.getState);
      if (s.status !== "ready") return null;
      return (
        <BlendContext.Provider value={tools}>
          <BlendPanel
            mapId={MAP}
            layer={layerIn(s.set)}
            run={run}
            onDraw={() => {}}
            onSea={onSea}
            onMark={() => {}}
          />
          <SeaPanel ocean={s.set.atlas.ocean} blended flows run={run} />
        </BlendContext.Provider>
      );
    }
    render(<Page />);
  });
  afterEach(async () => {
    cleanup();
    await store.flush();
    await server.close();
  });
  const onDisk = async (rel = YAML) => {
    await act(() => store.flush());
    return server.read(rel);
  };
  const undo = () => act(async () => void (await store.undo()));
  const slide = (name: RegExp, ...to: string[]) => {
    const slider = screen.getByRole<HTMLInputElement>("slider", { name });
    for (const value of to) fireEvent.input(slider, { target: { value } });
    act(() => slider.onchange!(new Event("change")));
  };

  it("on, a slider, undo and off: each is on disk, and off leaves nothing of it", async () => {
    const before = await onDisk();
    expect(before).not.toContain("engine:");
    fireEvent.click(screen.getByRole("checkbox", { name: "Blend into the sea" }));
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 2 ?\}/);

    // Many places on the way, one of them saved.
    slide(/How much of its edge/, "0.1", "0.15", "0.2");
    expect(tryPicture.mock.calls.map(([t]) => t?.blend.trim)).toEqual([0.1, 0.15, 0.2, undefined]);
    expect(await onDisk()).toMatch(/engine: 2, trim: 0.2/);
    // The sea is found by its own colour: there is no number to set, only the sea to click on.
    expect(screen.queryByRole("slider", { name: /How blue the sea is/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Click on the sea" }));
    expect(onSea).toHaveBeenCalledOnce();
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 2, trim: 0.2 ?\}/);
    await undo();
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 2 ?\}/);

    slide(/How far out/, "0.2");
    fireEvent.click(screen.getByRole("button", { name: "Back to the usual settings" }));
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 2 ?\}/);
    fireEvent.click(screen.getByRole("checkbox", { name: "Blend into the sea" }));
    // The first save lays the file out anew; what it says is the same.
    expect(yaml.load(await onDisk())).toEqual(yaml.load(before));
  });

  it("a picture of the first kind goes over to the softer sea with one press, and back with undo", async () => {
    await act(async () => void store.run("first", setFirst));
    expect(await onDisk()).toMatch(/engine: 1, trim: 0.1, fade: 0.2/);
    screen.getByRole("slider", { name: /How softly it fades/ });
    expect(screen.queryByRole("button", { name: "Click on the sea" })).toBeNull();
    slide(/How blue the sea is/, "20");
    expect(await onDisk()).toMatch(/land: 20/);
    await undo();
    fireEvent.click(screen.getByRole("button", { name: "Use the softer sea" }));
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 2, trim: 0.1 ?\}/);
    expect(screen.queryByRole("button", { name: "Use the softer sea" })).toBeNull();
    await undo();
    expect(await onDisk()).toMatch(/engine: 1, trim: 0.1, fade: 0.2/);
  });

  it("arrow presses on a slider are one step, saved after a pause or before any other key (R-130)", async () => {
    fireEvent.click(screen.getByRole("checkbox", { name: "Blend into the sea" }));
    const slider = screen.getByRole<HTMLInputElement>("slider", { name: /How much of its edge/ });
    // As the browser does it: `input`, `change` and the key going up, at every press.
    const press = (value: string) => {
      fireEvent.keyDown(slider, { key: "ArrowRight" });
      fireEvent.input(slider, { target: { value } });
      act(() => slider.onchange!(new Event("change")));
      fireEvent.keyUp(slider, { key: "ArrowRight" });
    };
    const step = () => store.nextStep("undo");
    const before = step();
    vi.useFakeTimers();
    try {
      for (const value of ["0.1", "0.15", "0.2"]) {
        press(value);
        act(() => void vi.advanceTimersByTime(300));
      }
      expect(step()).toBe(before);
      act(() => void vi.advanceTimersByTime(1000));
      expect(step()).not.toBe(before);
      // Ctrl+Z before the pause is over takes back what was just set.
      press("0.25");
      fireEvent.keyDown(slider, { key: "Control" });
    } finally {
      vi.useRealTimers();
    }
    expect(await onDisk()).toMatch(/trim: 0.25/);
    await undo();
    expect(await onDisk()).toMatch(/trim: 0.2 ?\}/);
    await undo();
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 2 ?\}/);
  });

  it("an arrow press is saved on its own map when the slider goes before the pause is over (R-130)", async () => {
    fireEvent.click(screen.getByRole("checkbox", { name: "Blend into the sea" }));
    const slider = screen.getByRole<HTMLInputElement>("slider", { name: /How much of its edge/ });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.input(slider, { target: { value: "0.25" } });
    cleanup();
    expect(await onDisk()).toMatch(/trim: 0.25/);
    expect(tryPicture.mock.lastCall).toEqual([null]);
  });

  it("a slider dragged away and back shows and previews what is saved again", async () => {
    fireEvent.click(screen.getByRole("checkbox", { name: "Blend into the sea" }));
    slide(/How much of its edge/, "0.1");
    const slider = screen.getByRole<HTMLInputElement>("slider", { name: /How much of its edge/ });
    // The browser sends no `change` when it is let go where it was.
    for (const end of [
      fireEvent.pointerUp,
      fireEvent.pointerCancel,
      fireEvent.keyUp,
      fireEvent.blur,
    ]) {
      for (const value of ["0.2", "0.1"]) fireEvent.input(slider, { target: { value } });
      expect(tryPicture.mock.lastCall![0]).not.toBeNull();
      end(slider);
      expect(tryPicture.mock.lastCall).toEqual([null]);
    }
    // None of that was a step to undo.
    await undo();
    expect(slider.value).toBe("0.05");
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 2 ?\}/);

    const reach = screen.getByRole<HTMLInputElement>("slider", { name: /How far the maps/ });
    const was = reach.value;
    for (const value of ["0.9", was]) fireEvent.input(reach, { target: { value } });
    fireEvent.pointerUp(reach);
    expect(trySea.mock.lastCall).toEqual([null]);

    // Let go somewhere else, `change` comes after the pointer: still one step.
    fireEvent.input(slider, { target: { value: "0.2" } });
    fireEvent.pointerUp(slider);
    act(() => slider.onchange!(new Event("change")));
    fireEvent.blur(slider);
    expect(await onDisk()).toMatch(/engine: 2, trim: 0.2/);
    await undo();
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 2 ?\}/);
  });

  it("the ocean's colour and reach", async () => {
    const ATLAS = "_atlas/atlas.yaml";
    const before = await onDisk(ATLAS);
    fireEvent.click(screen.getByRole("button", { name: "I choose it" }));
    // It starts from what the sea looks like now.
    expect(await onDisk(ATLAS)).toMatch(/color: '?"?#223344/);
    slide(/How far the maps' colours reach/, "0.8");
    expect(trySea).toHaveBeenCalledWith(expect.objectContaining({ reach: 0.8 }));
    expect(await onDisk(ATLAS)).toMatch(/reach: 0.8/);
    await undo();
    fireEvent.click(screen.getByRole("button", { name: "From the maps" }));
    expect(yaml.load(await onDisk(ATLAS))).toEqual(yaml.load(before));
  });
});

describe("shapes to leave out", () => {
  it("are kept as parts of the picture, and cut at its edge", () => {
    let set = runCommand(testSet(), blendIntoSea(MAP, "base", true));
    set = runCommand(set, setBlend(MAP, "base", { fade: 0.1 }));
    set = runCommand(set, leaveOut(MAP, "base", [[-30, 0], [300, 0], [300, 100]])); // prettier-ignore
    expect(layerIn(set).blend).toEqual({
      engine: 2,
      fade: 0.1,
      leaveOut: [[[0, 0], [0.5, 0], [0.5, 0.25]]], // prettier-ignore
    });
    expect(leftOutShapes(layerIn(set))).toEqual([[[0, 0], [300, 0], [300, 100]]]); // prettier-ignore
    set = runCommand(set, keepIn(MAP, "base", 0));
    expect(layerIn(set).blend).toEqual({ engine: 2, fade: 0.1 });
    set = runCommand(set, blendIntoSea(MAP, "base", false));
    expect(set.worlds.get("quessaly")).toEqual(testSet().worlds.get("quessaly"));
    expect(() => leaveOut(MAP, "base", [[0, 0], [1, 0], [1, 1]])(set)).toThrow("isn't blended"); // prettier-ignore
  });
});

describe("clicks on the sea", () => {
  it("are kept as parts of the picture, and take the place of a number for its blue", () => {
    let set = runCommand(testSet(), blendIntoSea(MAP, "base", true));
    set = runCommand(set, setBlend(MAP, "base", { land: 20 }));
    set = runCommand(set, showSea(MAP, "base", [[300, 100]])); // prettier-ignore
    expect(layerIn(set).blend).toEqual({ engine: 2, sea: [[0.5, 0.25]] });
    expect(seaClicks(layerIn(set))).toEqual([[300, 100]]);
    // They are work: the usual settings leave them, and they have their own way out.
    set = runCommand(set, usualBlend(MAP, "base"));
    expect(layerIn(set).blend!.sea).toHaveLength(1);
    set = runCommand(set, showSea(MAP, "base", []));
    expect(layerIn(set).blend).toEqual({ engine: 2 });
    expect(() => showSea(MAP, "base", [[-30, 5]])(set)).toThrow("Click on the picture itself");
  });
});

describe("a shape beside the picture", () => {
  it("is refused with a reason, also round a corner; one that reaches in is kept", () => {
    const set = runCommand(testSet(), blendIntoSea(MAP, "base", true));
    const { x, y, width: w, height: h } = layerIn(set);
    const draw = (...parts: [number, number][]) =>
      leaveOut(MAP, "base", parts.map(([a, b]) => [x + a * w, y + b * h])); // prettier-ignore
    const beside = [
      draw([1.1, 0.2], [1.4, 0.2], [1.4, 0.6]),
      draw([-0.5, -0.5], [-0.2, -0.5], [-0.2, -0.1]),
      // Cut to the edge point by point, this one would take the corner away.
      draw([2, 0.5], [2, 2], [0.5, 2]),
      // All the way round three sides.
      draw([-0.1, 0], [-0.1, 1.1], [1.1, 1.1], [1.1, 0], [1.2, 0], [1.2, 1.2], [-0.2, 1.2], [-0.2, 0]), // prettier-ignore
    ];
    for (const c of beside) expect(() => c(set)).toThrow("Pick the picture it is painted on first");
    for (const c of [
      draw([0.9, 0.2], [1.4, 0.2], [1.4, 0.6]),
      draw([-1, -1], [2, -1], [2, 2], [-1, 2]),
    ]) {
      expect(layerIn(runCommand(set, c)).blend!.leaveOut).toHaveLength(1);
    }
  });
});

describe("an edge that fades into the map round it (R-125)", () => {
  const TOWN = "oskmark";
  const recipe = (set: ReturnType<typeof testSet>, id = TOWN) => findMap(set, id)!.map.layers[0].blend; // prettier-ignore

  it("one switch turns the other off, and the shapes left out go along", () => {
    let set = runCommand(testSet(), blendIntoSea(TOWN, "base", true));
    set = runCommand(set, setBlend(TOWN, "base", { trim: 0.1, glow: 0.2, land: 20 }));
    set = runCommand(set, leaveOut(TOWN, "base", [[0, 0], [300, 0], [300, 100]])); // prettier-ignore
    const shapes = recipe(set)!.leaveOut;
    set = runCommand(set, fadeIntoMap(TOWN, "base", true));
    expect(recipe(set)).toEqual({ into: "land", leaveOut: shapes });
    expect([hasBlended(set), hasFlowing(set)]).toEqual([false, false]);
    set = runCommand(set, blendIntoSea(TOWN, "base", true));
    expect(recipe(set)).toEqual({ engine: 2, leaveOut: shapes });
    expect(hasBlended(set)).toBe(true);
    expect(recipe(runCommand(set, fadeIntoMap(TOWN, "base", false)))).toBeUndefined();
  });

  it("has no edge to mark from the first moment, before its picture is blended", () => {
    const flag = (set: ReturnType<typeof testSet>) =>
      buildEditorTree(set, (src) => src).byId.get(TOWN)!.map.layers[0].blended;
    expect(flag(testSet())).toBeUndefined();
    expect(flag(runCommand(testSet(), fadeIntoMap(TOWN, "base", true)))).toBe(true);
    expect(flag(runCommand(testSet(), blendIntoSea(TOWN, "base", true)))).toBeUndefined();
  });

  it("shows nothing until its blended picture is there, and the original if there will be none (R-129)", async () => {
    let fail = (_: Error) => {};
    vi.spyOn(blendApi, "picture").mockReturnValue(new Promise((_, no) => (fail = no)));
    vi.spyOn(blendApi, "sea").mockReturnValue(new Promise(() => {}));
    const set = runCommand(testSet(), fadeIntoMap(TOWN, "base", true));
    const { result, unmount } = renderHook(() =>
      useBlend({ set, viewId: null, hidden: () => false, plain: null }),
    );
    const layer = () =>
      buildEditorTree(set, (src) => src, { blend: result.current.tree }).byId.get(TOWN)!.map.layers[0]; // prettier-ignore
    expect(layer()).toMatchObject({ blended: true, softEdge: undefined });
    expect(layer().src).toMatch(/^data:/);
    // Other pictures are there at once.
    expect(result.current.tree.layers(MAP, findMap(set, MAP)!.map.layers as never)[0].src).toMatch(/\.png$/); // prettier-ignore
    await vi.waitFor(() => expect(blendApi.picture).toHaveBeenCalled());
    await act(async () => fail(new Error("no")));
    expect(layer().src).toMatch(/oskmark\.png$/);
    expect(layer().softEdge).toBeDefined();
    // Two pictures on one map, and a map that goes round: no soft edge, and no original either.
    const [own] = findMap(set, TOWN)!.map.layers;
    for (const change of [{ layers: [own, { ...own, id: "other", x: 100 }] }, { wrapX: true }]) {
      const map = { ...findMap(set, TOWN)!.map, ...change };
      const drawn = drawnLayers("quessaly", map, (src) => src);
      expect(drawn.map((l) => l.softEdge)).toEqual(drawn.map(() => undefined));
      // As on another map: nothing was asked for there yet.
      for (const l of result.current.tree.layers("new", drawn)) expect(l.src).toMatch(/^data:/);
    }
    unmount();
    vi.restoreAllMocks();
  });

  it("an original that shows after all fades softly, but not while one draws on it", () => {
    const soft = (set: ReturnType<typeof testSet>) =>
      buildEditorTree(set, (src) => src).byId.get(TOWN)!.map.layers[0].softEdge;
    expect(soft(testSet())).toBeUndefined();
    expect(soft(runCommand(testSet(), blendIntoSea(TOWN, "base", true)))).toBeUndefined();
    let set = runCommand(testSet(), fadeIntoMap(TOWN, "base", true));
    set = runCommand(set, setBlend(TOWN, "base", { trim: 0.1, fade: 0.1 }));
    const { x } = soft(set)!;
    expect(x[0]).toBeCloseTo(0.1);
    expect(x[1]).toBeCloseTo(0.2);

    // As useBlend gives the layers: the blended picture has its own edge.
    const made = vi.spyOn(blendApi, "picture").mockReturnValue(new Promise(() => {}));
    vi.spyOn(blendApi, "sea").mockReturnValue(new Promise(() => {}));
    set = runCommand(set, blendIntoSea(MAP, "base", true));
    const { result, unmount } = renderHook(() =>
      useBlend({ set, viewId: null, hidden: () => false, plain: TOWN }),
    );
    const layers = buildEditorTree(set, (src) => src, { blend: result.current.tree }).byId.get(TOWN)!.map.layers; // prettier-ignore
    expect(layers[0].softEdge).toBeUndefined();
    // Quick to make, so it doesn't wait for the lands.
    expect(made.mock.calls.map(([path]) => path)).toEqual([expect.stringContaining("oskmark")]);
    unmount();
    vi.restoreAllMocks();
  });

  it("the usual settings stay on land, and the sea's settings are never written", () => {
    let set = runCommand(testSet(), fadeIntoMap(TOWN, "base", true));
    set = runCommand(set, setBlend(TOWN, "base", { fade: 0.2, coast: 1, trim: 0.1 }));
    expect(recipe(set)).toEqual({ into: "land", fade: 0.2, coast: 1, trim: 0.1 });
    for (const c of [
      setBlend(TOWN, "base", { glow: 1 }),
      setBlend(TOWN, "base", { land: 9 }),
      showSea(TOWN, "base", [[9, 9]]),
      newerSea(TOWN, "base"),
    ])
      // prettier-ignore
      expect(() => c(set)).toThrow("isn't blended into the sea");
    set = runCommand(set, usualBlend(TOWN, "base"));
    expect(recipe(set)).toEqual({ into: "land" });
  });

  it("is on for a new map inside another, and off for the ones there are, wherever they go", () => {
    const made = (where: Parameters<typeof addMap>[0]["where"]) =>
      runCommand(testSet(), addMap({ id: "town", name: "Town", image: { src: "images/town.png", width: 800, height: 600 }, scale: { unitsPerPixel: 1, unitLabel: "px" }, where })); // prettier-ignore
    const town = made({ kind: "inside", parent: MAP });
    expect(recipe(town, "town")).toEqual({ into: "land" });
    expect(recipe(made({ kind: "ocean", world: { id: "quessaly" } }), "town")).toBeUndefined();
    // On the ocean there is no map round it; back inside it is a map there was.
    const atSea = runCommand(town, moveToOcean("town"));
    expect(findMap(atSea, "town")!.map.layers[0]).not.toHaveProperty("blend");
    expect(recipe(runCommand(atSea, nestMap("town", MAP)), "town")).toBeUndefined();
    // A sea one stays, both ways.
    const island = runCommand(town, blendIntoSea("town", "base", true));
    const sea = runCommand(island, moveToOcean("town"));
    expect(recipe(sea, "town")).toEqual({ engine: 2 });
    expect(recipe(runCommand(sea, nestMap("town", MAP)), "town")).toEqual({ engine: 2 });
  });

  it("the panel shows its own settings, and nothing of the sea", () => {
    const run = vi.fn(() => true);
    const panel = (inside: boolean, blend?: BlendV2) => {
      cleanup();
      const layer = { ...layerIn(testSet()), blend };
      const none = () => {};
      render(<BlendPanel mapId={MAP} inside={inside} layer={layer} run={run} onDraw={none} onSea={none} onMark={none} />); // prettier-ignore
      const box = (name: RegExp) => screen.queryByRole<HTMLInputElement>("checkbox", { name });
      return [box(/^Fade its edge/)?.checked, box(/^Blend into the sea/)?.checked];
    };
    expect(panel(false)).toEqual([undefined, false]);
    expect(panel(true)).toEqual([false, false]);
    expect(panel(true, { engine: 2 })).toEqual([false, true]);
    expect(panel(true, { into: "land", trim: 0.1 })).toEqual([true, false]);
    const sliders = screen.getAllByRole("slider").map((s) => s.getAttribute("aria-label") ?? (s as HTMLInputElement).labels![0].textContent); // prettier-ignore
    expect(sliders.map((s) => s!.replace(/: \d+%/, ""))).toEqual([
      "How wide",
      "How uneven",
      "Cut off the border",
    ]);
    expect(screen.queryByRole("button", { name: "Click on the sea" })).toBeNull();
    expect(screen.queryByText(/ocean|coast/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to the usual settings" }));
    expect(run).toHaveBeenCalledOnce();
    cleanup();
  });
});

describe("the preview", () => {
  interface Asked {
    path: string;
    blend: BlendV2;
    quick: boolean;
    signal: AbortSignal;
    answer: () => Promise<void>;
    fail: (why: string) => Promise<void>;
  }
  let asked: Asked[];
  let previews: BlendPreviews;
  const seas: SeaRequest[] = [];
  const settle = async (then?: () => void) => {
    await act(async () => {
      then?.();
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });
  };
  beforeEach(() => {
    vi.useFakeTimers();
    asked = [];
    seas.length = 0;
    let made = 0;
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: () => `blob:${++made}`, revokeObjectURL: vi.fn() }),
    );
    const api: BlendApi = {
      picture: (path, blend, quick, signal) =>
        new Promise((resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("stopped")));
          const answer = () => settle(() => resolve(new Blob()));
          const fail = (why: string) => settle(() => reject(new Error(why)));
          asked.push({ path, blend, quick, signal, answer, fail });
        }),
      sea: async (request) => {
        seas.push(request);
        return { color: "#102030" };
      },
    };
    previews = new BlendPreviews(api, async () => {});
  });
  afterEach(() => {
    previews.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const wanted = (trim: number, moving = false): WantedPicture => ({ slot: "a", path: "p.png", blend: { trim }, moving }); // prettier-ignore
  const sea = (view: string | null): SeaRequest => ({ view, ocean: {}, onOcean: [], maps: [] });
  const now = () => previews.getShown().pictures.get("a");

  it("asks for the newest only, and keeps the old picture until the next is in", async () => {
    previews.want([wanted(0.1)], sea(null));
    expect(now()).toEqual({ url: undefined, problem: undefined, busy: true });
    await asked[0].answer();
    expect(now()).toMatchObject({ url: "blob:1", busy: false });
    expect(seas).toHaveLength(1);

    for (const trim of [0.11, 0.12, 0.13, 0.14]) previews.want([wanted(trim, true)], sea(null));
    expect(now()).toMatchObject({ url: "blob:1", busy: true });
    // One at a time: 0.12 and 0.13 are never made.
    await asked[1].answer();
    expect(asked.slice(1).map((a) => [a.blend.trim, a.quick])).toEqual([[0.11, true], [0.14, true]]); // prettier-ignore
    await asked[2].answer();
    expect(now()).toMatchObject({ url: "blob:3", busy: true });
    // It rests: now the whole one.
    await settle(() => vi.advanceTimersByTime(1000));
    expect([asked[3].blend.trim, asked[3].quick]).toEqual([0.14, false]);
    // It moves on: nobody waits for that one any more.
    previews.want([wanted(0.2, true)], sea(null));
    expect(asked[3].signal.aborted).toBe(true);
    await settle();
    await asked[4].answer();
    previews.want([wanted(0.2)], sea(null));
    await settle(() => vi.advanceTimersByTime(1000));
    await asked[5].answer();
    expect(now()).toMatchObject({ url: "blob:5", busy: false });
    // Undo: it is still here, so nothing is asked.
    previews.want([wanted(0.1)], sea(null));
    expect(now()).toMatchObject({ url: "blob:1", busy: false });
    expect(asked).toHaveLength(6);
  });

  it("says why it failed and shows the original, until it is tried again or changed", async () => {
    previews.want([wanted(0.1)], null);
    await asked[0].answer();
    previews.want([wanted(0.3)], null);
    await asked[1].fail("The file p.png is missing.");
    expect(now()).toEqual({ url: undefined, problem: "The file p.png is missing.", busy: false });
    previews.retry();
    expect(now()).toMatchObject({ problem: undefined, busy: true });
    await asked[2].answer();
    expect(now()).toMatchObject({ url: expect.any(String), problem: undefined });
    // Switched off.
    previews.want([], null);
    expect(now()).toBeUndefined();
  });

  it("asks for the sea again once a picture that failed is back", async () => {
    previews.want([wanted(0.1)], sea(null));
    await asked[0].fail("The file p.png is missing.");
    expect(seas).toHaveLength(1);
    previews.retry();
    await settle();
    await asked[1].answer();
    expect(seas).toHaveLength(2);
  });

  it("never lays the sea of one view on another", async () => {
    previews.want([], sea(null));
    await settle();
    expect(previews.getShown().sea).toEqual({ color: "#102030" });
    previews.want([], sea("oskmark"));
    expect(previews.getShown().sea).toBeNull();
    await settle();
    previews.want([], sea(null));
    expect(previews.getShown().sea).toEqual({ color: "#102030" });
    expect(seas).toHaveLength(2);
  });
});

it("the canvas gets the blended picture and the sea; a map's own water colour stays", () => {
  const set = testSet();
  const tint = { src: "t", x: 0, y: 0, width: 1, height: 1 };
  const tree = buildEditorTree(set, (p) => p, {
    blend: {
      layers: (id, layers) => (id === MAP ? layers.map((l) => ({ ...l, src: "blob:1", blended: true })) : layers), // prettier-ignore
      seaOf: (id) => (id === null ? { color: "#102030", tint } : null),
    },
  });
  expect(tree.byId.get(MAP)!.map.layers[0]).toMatchObject({ src: "blob:1", blended: true });
  expect(tree.byId.get("oskmark")!.map.layers[0].blended).toBeUndefined();
  expect(tree.ocean).toMatchObject({ color: "#102030", tint });
});
