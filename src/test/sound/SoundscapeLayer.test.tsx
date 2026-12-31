import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import type { AtlasProject, Point } from "@/atlas/content/schema";
import { nextView, type TreeView, type ViewCamera } from "@/atlas/ocean/zoomHandoff";
import { buildMapTree, worldTurn } from "@/atlas/ocean/mapTree";
import { placeInView } from "@/atlas/canvas/scene";
import { apply } from "@/atlas/canvas/matrix";
import { atlasSounds } from "@/atlas/sound/resolveSoundscape";
import { SoundscapeLayer } from "@/atlas/sound/SoundscapeLayer";
import { SoundSettingsProvider, useSoundSettings } from "@/atlas/sound/SoundSettingsProvider";
import { _resetSoundPrefsForTests } from "@/atlas/sound/soundPrefs";
import { _resetCalmModeForTests, setCalmMode } from "@/hooks/use-reduce-motion";
import { deepTree } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

const heard = (src: string, w: number, h: number) => {
  const points: Point[] = [[0, 0], [w, 0], [w, h], [0, h]]; // prettier-ignore
  return { areas: [{ id: "area-0", points, bed: { src } }] };
};
const SOUNDS: Record<string, ReturnType<typeof heard>> = {
  isle: heard("isle.ogg", 4000, 3000),
  inn: heard("inn.ogg", 900, 1400),
};
const maps = [...deepTree.byId.values()].map(({ map }) => ({ ...map, soundscape: SOUNDS[map.id] }));
const ocean: AtlasProject["ocean"] = {
  ...deepTree.ocean!,
  onOcean: deepTree.roots.map((r) => r.placement!),
  sound: { bed: { src: "hum.ogg" } },
};
const tree = buildMapTree({ ...makeProject({ maps }), ocean });
const sounds = atlasSounds(tree);

// The canvas: a camera in the pixels of the view, and Leaflet's end of a move.
let camera: ViewCamera = { center: [0, 0], zoom: 0 };
let height = 0;
const listeners = new Set<() => void>();
const leaflet = {
  getSize: () => ({ x: 1000, y: 700 }),
  getZoom: () => camera.zoom,
  getCenter: () => ({ lng: camera.center[0], lat: height - camera.center[1] }),
  on: (e: string, f: () => void) => e === "moveend" && listeners.add(f),
  off: (e: string, f: () => void) => e === "moveend" && listeners.delete(f),
};
vi.mock("react-leaflet", () => ({ useMap: () => leaflet }));

let fetched: string[] = [];
let started = 0;
const broken = new Set<string>();
const param = () => ({
  value: 0,
  setValueAtTime() {},
  linearRampToValueAtTime() {},
  cancelScheduledValues() {},
});
const wire = { connect() {}, disconnect() {} };
const deps = {
  createContext: () => {
    const ctx = {
      state: "suspended",
      currentTime: 0,
      destination: {},
      createGain: () => ({ ...wire, gain: param() }),
      createBufferSource: () => ({ ...wire, stop() {}, start: () => void started++ }),
      decodeAudioData: async () => ({ duration: 9, length: 9, numberOfChannels: 1 }),
      resume: async () => void (ctx.state = "running"),
      suspend: async () => void (ctx.state = "suspended"),
      close: async () => {},
    };
    return ctx as unknown as AudioContext;
  },
  fetchAudio: async (url: string) => {
    const src = url.split("/").at(-1)!;
    fetched.push(src);
    if (broken.has(src)) throw new Error("offline");
    return new ArrayBuffer(8);
  },
  canPlay: () => true,
};

let settings: ReturnType<typeof useSoundSettings>;
function Grab() {
  const s = useSoundSettings();
  useEffect(() => {
    settings = s;
  });
  return null;
}
const page = (view: TreeView) => {
  const node = view.kind === "map" ? tree.byId.get(view.mapId)! : undefined;
  height = node?.map.height ?? tree.ocean!.height;
  return (
    <SoundSettingsProvider deps={deps} audioAvailable={true}>
      <SoundscapeLayer
        sounds={sounds}
        tree={tree}
        view={view}
        viewHeight={height}
        turn={node ? worldTurn(tree, node) : 0}
      />
      <Grab />
    </SoundSettingsProvider>
  );
};
const rest = () => act(() => vi.advanceTimersByTimeAsync(200));

/** Zooms on a spot of the inn, through every map on the way, resting at each step. */
async function wheel(show: (v: TreeView) => void, view: TreeView, dz: number, steps: number) {
  const trail: string[] = [];
  for (let i = 0; i < steps; i++) {
    camera = { ...camera, zoom: camera.zoom + dz };
    const r = nextView(tree, view, camera, { width: 1000, height: 700 }, { direction: dz > 0 ? "in" : "out" }); // prettier-ignore
    if (r.kind !== "stay") {
      ({ view, camera } = r);
      show(view);
      trail.push(view.kind === "map" ? view.mapId : "ocean");
    }
    listeners.forEach((f) => f());
    await rest();
  }
  return { view, trail };
}

describe("SoundscapeLayer over the whole canvas (R-123)", () => {
  const OCEAN: TreeView = { kind: "ocean" };
  beforeEach(() => {
    vi.useFakeTimers();
    _resetSoundPrefsForTests();
    _resetCalmModeForTests();
    fetched = [];
    broken.clear();
    started = 0;
    camera = { center: apply(placeInView(tree, OCEAN, "inn")!, [450, 600]), zoom: -4 };
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const start = async () => {
    const shown = render(page(OCEAN));
    await act(async () => settings.enableSound());
    await rest();
    return (v: TreeView) => shown.rerender(page(v));
  };

  it("sea, land, town, inn and back: each music starts once on the way, none at a handoff", async () => {
    const show = await start();
    const asked = vi.spyOn(settings.engine, "crossfadeTo");
    const into = await wheel(show, OCEAN, 0.25, 45);
    expect(into.trail.slice(0, 3)).toEqual(["isle", "town", "inn"]);
    // The town has no sound of its own: the isle's goes on.
    expect(asked.mock.calls.map(([bed]) => bed?.src)).toEqual(["isle.ogg", "inn.ogg"]);
    expect(started).toBe(3);
    const out = await wheel(show, into.view, -0.25, 45);
    expect(out.trail.slice(-3)).toEqual(["town", "isle", "ocean"]);
    expect(asked.mock.calls.map(([bed]) => bed?.src).slice(2)).toEqual(["isle.ogg", "hum.ogg"]);
    expect(started).toBe(5);
    expect(fetched).toEqual(["hum.ogg", "isle.ogg", "inn.ogg"]);
    expect(settings.ambiencePlaying).toBe(true);
  });

  it.each([
    ["muted", () => settings.setMuted(true), () => settings.setMuted(false)],
    ["calm", () => setCalmMode(true), () => setCalmMode(false)],
  ])("%s: fetches nothing on the way, and plays the place one is at after", async (_, off, on) => {
    const show = await start();
    act(off);
    await rest();
    await wheel(show, OCEAN, 0.25, 45);
    expect(fetched).toEqual(["hum.ogg"]);
    act(on);
    await rest();
    expect(fetched).toEqual(["hum.ogg", "inn.ogg"]);
  });

  it("a file that can't be had: the old music ends, and it is asked for again after a while", async () => {
    broken.add("hum.ogg");
    const show = await start();
    const move = async () => {
      listeners.forEach((f) => f());
      await rest();
    };
    await move();
    await move();
    expect(fetched).toEqual(["hum.ogg"]);
    const into = await wheel(show, OCEAN, 0.25, 45);
    expect(settings.ambiencePlaying).toBe(true);
    await wheel(show, into.view, -0.25, 45);
    // Back at sea, one more try; the isle's music doesn't go on there.
    expect(fetched).toEqual(["hum.ogg", "isle.ogg", "inn.ogg", "hum.ogg"]);
    expect(settings.engine.hasBed).toBe(false);
    expect(settings.ambiencePlaying).toBe(false);
    broken.clear();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await move();
    expect(fetched.slice(4)).toEqual(["hum.ogg"]);
    expect(settings.ambiencePlaying).toBe(true);
  });

  it("nothing is fetched before the sound is turned on, and leaving the page stops it", async () => {
    const { unmount } = render(page(OCEAN));
    await rest();
    expect(fetched).toEqual([]);
    await act(async () => settings.enableSound());
    await rest();
    const { engine } = settings;
    expect(engine.hasBed).toBe(true);
    unmount();
    expect(engine.hasBed).toBe(false);
  });
});
