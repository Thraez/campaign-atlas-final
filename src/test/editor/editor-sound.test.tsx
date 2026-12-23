import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Point } from "@/atlas/content/schema";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import * as c from "@/editor/model/commands";
import * as s from "@/editor/model/sound";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { SoundInspector, SoundPanel, type SoundTool } from "@/editor/panels/SoundPanels";
import { runCommand, testSet, TEST_NOTES } from "../helpers/editorSet";

const engine = vi.hoisted(() => ({
  crossfadeTo: vi.fn(async (_area: { bed: { src: string } }) => "playing"),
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
    expect(engine.crossfadeTo.mock.calls[0][0].bed.src).toBe(
      `${window.location.origin}/__atlas/v2/audio?path=quessaly%2F_atlas%2Faudio%2Ffrog-chorus.ogg`,
    );
    screen.getByRole("button", { name: "Stop" });
    engine.dispose.mockClear();
    view.unmount();
    expect(engine.dispose).toHaveBeenCalled();
  });
});
