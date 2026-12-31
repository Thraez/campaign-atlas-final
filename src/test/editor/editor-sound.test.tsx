import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Point } from "@/atlas/content/schema";
import { oceanSoundShips } from "@/atlas/content/resolveCampaign";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import * as c from "@/editor/model/commands";
import * as s from "@/editor/model/sound";
import { typedSound } from "@/editor/model/soundFile";
import { campaignVerdicts } from "@/editor/model/verdicts";
import {
  OceanSoundFold,
  SoundInspector,
  SoundPanel,
  type SoundTool,
} from "@/editor/panels/SoundPanels";
import { runCommand, testSet, TEST_NOTES } from "../helpers/editorSet";

const engine = vi.hoisted(() => ({
  crossfadeTo: vi.fn(async (_bed: { src: string }) => "playing"),
  dispose: vi.fn(),
}));
vi.mock("@/atlas/sound/AudioEngine", () => ({
  AudioEngine: class {
    setMasterGain() {}
    unlock = async () => true;
    crossfadeTo = engine.crossfadeTo;
    dispose = engine.dispose;
  },
}));

const M = "quessaly-world";
const SRC = "audio/frog-chorus.ogg";
const SHAPE: Point[] = [
  [10, 10],
  [60, 10],
  [60, 60],
];
const map = (set: SourceSet, id = M) => c.findMap(set, id)!.map;
const last = (set: SourceSet) => map(set).sound!.at(-1)!;
const heard = (set: SourceSet, campaign: string, id: string) =>
  campaignVerdicts(set, TEST_NOTES, campaign).sound(M, id) === null;

describe("sound commands", () => {
  it("a drawn sound starts hidden from every campaign, and can be shown to one", () => {
    const set = runCommand(testSet(), s.addSound(M, "sound-1", SRC, SHAPE));
    expect(last(set).visibility).toBe("dm");
    for (const id of set.atlas.campaigns) expect(heard(set, id, "sound-1")).toBe(false);
    const shown = runCommand(set, s.setSoundVisibility(M, "sound-1", "main", "player"));
    expect(heard(shown, "main", "sound-1")).toBe(true);
    expect(heard(shown, "sandbox", "sound-1")).toBe(false);
  });

  it("one on an area is heard by exactly those who see the area", () => {
    const set = runCommand(testSet(), s.addSound(M, "sound-1", SRC, "saltmeadow"));
    for (const id of set.atlas.campaigns) {
      const sees = campaignVerdicts(set, TEST_NOTES, id).region(M, "saltmeadow") === null;
      expect(heard(set, id, "sound-1")).toBe(sees);
    }
    expect(heard(set, "main", "sound-1")).toBe(true);
    const at = { kind: "region", mapId: M, regionId: "saltmeadow" } as const;
    const off = runCommand(set, c.setVisibility(at, "main", "dm"));
    expect(heard(off, "main", "sound-1")).toBe(false);
    expect(() => s.setSoundVisibility(M, "sound-1", "main", "player")(set)).toThrow("area");
  });

  it("taken off its area it keeps the shape, for the DM only", () => {
    const set = runCommand(testSet(), s.addSound(M, "sound-1", SRC, "saltmeadow"));
    const own = runCommand(set, s.moveSound(M, "sound-1", null));
    expect(last(own)).toEqual({
      id: "sound-1",
      points: map(set).regions!.find((r) => r.id === "saltmeadow")!.points,
      visibility: "dm",
      bed: { src: SRC },
    });
    const back = runCommand(own, s.moveSound(M, "sound-1", "saltmeadow"));
    expect(last(back)).toEqual(last(set));
  });

  it("refuses a sound with no file, no size or no area", () => {
    const set = testSet();
    const flat: Point[] = [
      [0, 0],
      [5, 5],
      [10, 10],
    ];
    expect(() => s.addSound(M, "x", "", SHAPE)(set)).toThrow("file");
    expect(() => s.addSound(M, "x", SRC, flat)(set)).toThrow("area");
    expect(() => s.addSound(M, "x", SRC, "no-such")(set)).toThrow("gone");
  });

  it("numbers a new one past every map's, and deletes only the one named", () => {
    const set = runCommand(testSet(), s.addSound(M, s.newSoundId(testSet()), SRC, SHAPE));
    expect(last(set).id).toBe("sound-1");
    expect(s.newSoundId(set)).toBe("sound-2");
    expect(map(runCommand(set, s.deleteSound(M, "sound-1"))).sound).toEqual(
      map(testSet()).sound ?? [],
    );
  });
});

describe("the sound of the sea", () => {
  const sea = { world: "quessaly", bed: { src: SRC } };
  const heardBy = (set: SourceSet) =>
    set.atlas.campaigns.filter((id) => oceanSoundShips(set.atlas.ocean, id));

  it("starts hidden, is shown to one campaign, keeps that with another file, and goes", () => {
    const start = testSet();
    const set = runCommand(start, s.setOceanSound(sea));
    expect(heardBy(set)).toEqual([]);
    const shown = runCommand(set, s.setOceanSoundVisibility("main", "player"));
    expect(heardBy(shown)).toEqual(["main"]);
    const other = runCommand(shown, s.setOceanSound({ ...sea, bed: { src: "audio/b.mp3" } }));
    expect(heardBy(other)).toEqual(["main"]);
    expect(runCommand(other, s.setOceanSound(null))).toEqual(start);
    expect(() => s.setOceanSound({ ...sea, world: "gone" })(start)).toThrow("gone");
    expect(() => s.setOceanSoundVisibility("main", "player")(start)).toThrow("gone");
  });

  it("isn't heard by a campaign made later, and forgets one that is deleted", () => {
    const { atlas } = runCommand(testSet(), s.setOceanSound(sea));
    const sound = { ...sea, visibility: "player" as const };
    const all = { ...testSet(), atlas: { ...atlas, ocean: { ...atlas.ocean, sound } } };
    const more = runCommand(all, c.addCampaign("third", "Third", null));
    expect(heardBy(more)).toEqual(["main", "sandbox"]);
    const less = runCommand(more, c.deleteCampaign("sandbox"));
    expect(less.atlas.ocean.sound!.visibility).toEqual({ main: "player" });
  });
});

describe("a typed sound file", () => {
  const known = [SRC, "audio/Rain.ogg", "audio/Rain.mp3"];
  it("is found without its folder, ending or capitals", () => {
    for (const t of ["frog-chorus", " Frog-Chorus.OGG ", "audio/frog-chorus", SRC]) {
      expect(typedSound(t, known)).toEqual({ src: SRC });
    }
    expect(typedSound("rain.mp3", known)).toEqual({ src: "audio/Rain.mp3" });
  });
  it("is refused when it is unknown, unclear or not a safe address", () => {
    expect(typedSound("rain", known)).toEqual({ problem: expect.stringContaining("Rain.mp3") });
    expect(typedSound("toad", known)).toEqual({ problem: expect.stringContaining("toad") });
    for (const t of ["http://x.test/a.ogg", "file:///c/a.ogg", "https://"]) {
      expect(typedSound(t, known)).toEqual({ problem: expect.stringContaining("https://") });
    }
    const web = "https://x.test/a.ogg";
    expect(typedSound(web, known)).toEqual({ src: web });
  });
});

describe("sound panels", () => {
  beforeEach(() => {
    engine.crossfadeTo.mockClear();
    vi.stubGlobal("fetch", async () =>
      Response.json({ images: [], audio: [SRC], unusableAudio: ["Deep Drums.ogg"] }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("needs a file and a shape, and says who hears one on an area", async () => {
    const onFinish = vi.fn();
    function Harness({ points }: { points: number }) {
      const [tool, setTool] = useState<SoundTool>({ src: "", regionId: "" });
      return (
        <SoundPanel
          map={map(testSet())}
          world="quessaly"
          tool={tool}
          points={points}
          seenBy={() => ["Main"]}
          onTool={(patch) => setTool({ ...tool, ...patch })}
          onPick={() => {}}
          onFinish={onFinish}
          onUndoPoint={() => {}}
          onClose={() => {}}
        />
      );
    }
    const view = render(<Harness points={0} />);
    await waitFor(() => screen.getByText(/Deep Drums.ogg/));
    expect(screen.queryByRole("button", { name: "Add sound" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Sound file"), { target: { value: SRC } });
    const add = () => screen.getByRole<HTMLButtonElement>("button", { name: "Add sound" });
    expect(add().disabled).toBe(true);
    view.rerender(<Harness points={3} />);
    expect(add().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Where it plays"), { target: { value: "saltmeadow" } });
    screen.getByText(/players of Main hear it too/);
    fireEvent.click(add());
    expect(onFinish).toHaveBeenCalled();
  });

  it("plays the file through the editor's route, and stops when closed", async () => {
    const set = runCommand(testSet(), s.addSound(M, "sound-1", SRC, SHAPE));
    const view = render(
      <SoundInspector
        set={set}
        map={map(set)}
        world="quessaly"
        sound={last(set)}
        verdictsFor={(id) => campaignVerdicts(set, TEST_NOTES, id)}
        run={() => true}
        onClose={() => {}}
      >
        {null}
      </SoundInspector>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    });
    expect(engine.crossfadeTo.mock.calls[0][0].src).toBe(
      `${window.location.origin}/__atlas/v2/audio?path=quessaly%2F_atlas%2Faudio%2Ffrog-chorus.ogg`,
    );
    screen.getByRole("button", { name: "Stop" });
    engine.dispose.mockClear();
    view.unmount();
    expect(engine.dispose).toHaveBeenCalled();
  });

  it("gives the sea a sound from another world's folder, and says who hears it", async () => {
    let set = testSet();
    const Harness = () => {
      const [now, setNow] = useState(set);
      set = now;
      return (
        <OceanSoundFold
          set={now}
          run={(_label, command) => {
            setNow(runCommand(now, command));
            return true;
          }}
        />
      );
    };
    render(<Harness />);
    expect(screen.queryByLabelText("Sound file")).toBeNull();
    fireEvent.click(screen.getByText("Sound of the sea"));
    await waitFor(() => screen.getByText(/Deep Drums.ogg/));
    expect(screen.queryByText("Who hears it")).toBeNull();
    fireEvent.change(screen.getByLabelText("From the folder of"), { target: { value: "skerrow" } });
    expect(set.atlas.ocean.sound).toBeUndefined();
    fireEvent.change(screen.getByLabelText("Sound file"), { target: { value: SRC } });
    expect(set.atlas.ocean.sound).toMatchObject({ world: "skerrow", visibility: "dm" });
    const [first] = screen.getAllByLabelText(/who sees it$/);
    fireEvent.change(first, { target: { value: "player" } });
    expect(set.atlas.ocean.sound!.visibility).toEqual({ main: "player", sandbox: "dm" });
    // Looking in another folder changes nothing until a file is chosen there.
    fireEvent.change(screen.getByLabelText("From the folder of"), {
      target: { value: "quessaly" },
    });
    expect(set.atlas.ocean.sound!.world).toBe("skerrow");
    fireEvent.click(screen.getByRole("button", { name: "Remove the sound of the sea" }));
    expect(set.atlas).toEqual(testSet().atlas);
    await act(async () => {});
  });

  it("lets the DM choose again for the sea when the sound's world is gone", async () => {
    const start = runCommand(testSet(), s.setOceanSound({ world: "quessaly", bed: { src: SRC } }));
    const { ocean } = start.atlas;
    const sound = { ...ocean.sound!, world: "gone" };
    const set: SourceSet = {
      ...start,
      atlas: { ...start.atlas, ocean: { ...ocean, sound }, worlds: ["quessaly"] },
      worlds: new Map([["quessaly", start.worlds.get("quessaly")!]]),
    };
    const run = vi.fn((_label: string, _c: c.Command) => true);
    render(<OceanSoundFold set={set} run={run} />);
    if (!screen.queryByLabelText("Sound file")) {
      fireEvent.click(screen.getByText("Sound of the sea"));
    }
    await waitFor(() => screen.getByText(/Deep Drums.ogg/));
    expect(screen.getByLabelText<HTMLSelectElement>("From the folder of").value).toBe("quessaly");
    screen.getByText(/The world its file was in is gone/);
    fireEvent.change(screen.getByLabelText("Sound file"), { target: { value: SRC } });
    expect(run.mock.calls[0][1](set).atlas.ocean.sound!.world).toBe("quessaly");
  });

  it("takes a typed name for either file, and changes nothing for an unknown one", async () => {
    const set = runCommand(testSet(), s.addSound(M, "sound-1", SRC, SHAPE));
    const run = vi.fn((_label: string, _c: c.Command) => true);
    render(
      <SoundInspector
        set={set}
        map={map(set)}
        world="quessaly"
        sound={last(set)}
        verdictsFor={(id) => campaignVerdicts(set, TEST_NOTES, id)}
        run={run}
        onClose={() => {}}
      >
        {null}
      </SoundInspector>,
    );
    await screen.findAllByText(/Deep Drums.ogg/);
    const type = (label: string, value: string) => {
      const el = screen.getByLabelText(label);
      fireEvent.change(el, { target: { value } });
      fireEvent.keyDown(el, { key: "Enter" });
    };
    type("Or type its name or web address", "toad");
    screen.getByText(/no sound file called "toad"/);
    expect(run).not.toHaveBeenCalled();
    type("Or type the second file's name or web address", "Frog-Chorus");
    expect(last(runCommand(set, run.mock.calls[0][1])).bed.srcFallback).toBe(SRC);
  });
});
