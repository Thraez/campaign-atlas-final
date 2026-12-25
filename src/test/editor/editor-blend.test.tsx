/** R-122: blending a picture into the sea in the editor: what is saved, and what the preview shows. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import yaml from "js-yaml";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlendV2 } from "@/atlas/content/schemaV2";
import type { BlendApi, SeaRequest } from "@/editor/blend/api";
import { BlendPanel } from "@/editor/blend/BlendPanel";
import { BlendPreviews, type WantedPicture } from "@/editor/blend/previews";
import { SeaPanel } from "@/editor/blend/SeaPanel";
import { BlendContext, type BlendTools } from "@/editor/blend/useBlend";
import { blendIntoSea, keepIn, leaveOut, leftOutShapes, setBlend } from "@/editor/model/blend";
import { findMap } from "@/editor/model/commands";
import { buildEditorTree } from "@/editor/model/tree";
import { EditorStore } from "@/editor/store";
import { editorServer } from "../helpers/editorServer";
import { runCommand, testSet } from "../helpers/editorSet";

const MAP = "quessaly-world";
const YAML = "quessaly/_atlas/world.yaml";
const layerIn = (set: ReturnType<typeof testSet>) => findMap(set, MAP)!.map.layers[0];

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
  beforeEach(async () => {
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
            onMark={() => {}}
          />
          <SeaPanel ocean={s.set.atlas.ocean} blended run={run} />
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
    expect(before).not.toContain("blend");
    fireEvent.click(screen.getByRole("checkbox", { name: "Blend into the sea" }));
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 1 ?\}/);

    // Many places on the way, one of them saved.
    slide(/How much of its edge/, "0.1", "0.15", "0.2");
    expect(tryPicture.mock.calls.map(([t]) => t?.blend.trim)).toEqual([0.1, 0.15, 0.2, undefined]);
    expect(await onDisk()).toMatch(/engine: 1, trim: 0.2/);
    slide(/How blue the sea is/, "20");
    expect(await onDisk()).toMatch(/land: 20/);
    await undo();
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 1, trim: 0.2 ?\}/);
    await undo();
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 1 ?\}/);

    slide(/How softly/, "0.2");
    fireEvent.click(screen.getByRole("button", { name: "Back to the usual settings" }));
    expect(await onDisk()).toMatch(/blend: ?\{ ?engine: 1 ?\}/);
    fireEvent.click(screen.getByRole("checkbox", { name: "Blend into the sea" }));
    // The first save lays the file out anew; what it says is the same.
    expect(yaml.load(await onDisk())).toEqual(yaml.load(before));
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
      engine: 1,
      fade: 0.1,
      leaveOut: [[[0, 0], [0.5, 0], [0.5, 0.25]]], // prettier-ignore
    });
    expect(leftOutShapes(layerIn(set))).toEqual([[[0, 0], [300, 0], [300, 100]]]); // prettier-ignore
    set = runCommand(set, keepIn(MAP, "base", 0));
    expect(layerIn(set).blend).toEqual({ engine: 1, fade: 0.1 });
    set = runCommand(set, blendIntoSea(MAP, "base", false));
    expect(set.worlds.get("quessaly")).toEqual(testSet().worlds.get("quessaly"));
    expect(() => leaveOut(MAP, "base", [[0, 0], [1, 0], [1, 1]])(set)).toThrow("isn't blended"); // prettier-ignore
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
