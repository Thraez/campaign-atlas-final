// @vitest-environment node
/** What a change shows by the way is said, whichever way the change was made. */
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as c from "@/editor/model/commands";
import { renewNoteEntry } from "@/editor/model/noteCommands";
import { addSound, moveSound, setSoundVisibility } from "@/editor/model/sound";
import { NOTICED_MS, takeStep, warnNewlyShown, wentElsewhere } from "@/editor/shell/warnNewlyShown";
import { EditorStore } from "@/editor/store";
import { editorServer } from "@/test/helpers/editorServer";

const HASKEL = "quessaly/npcs/haskel-thimbleby.md";
let server: ReturnType<typeof editorServer>;
let store: EditorStore;
const ready = () => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error(JSON.stringify(s));
  return s;
};
beforeEach(async () => {
  server = editorServer();
  store = new EditorStore(server.api, async () => "");
  await store.load();
  vi.useFakeTimers();
  vi.spyOn(toast, "warning").mockReturnValue("warning");
  vi.spyOn(toast, "error").mockReturnValue(1);
  vi.spyOn(toast, "dismiss").mockReturnValue(1);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await server.close();
});

const run = (command: c.Command) => {
  const before = store.getState();
  expect(store.run("Edit", command)).toBeNull();
  warnNewlyShown(store, before);
};
const said = () => vi.mocked(toast.warning).mock.calls.map(([text]) => text as string);
const button = () =>
  vi.mocked(toast.warning).mock.calls.at(-1)![1]!.action as unknown as {
    label: string;
    onClick: () => void;
  };
/** The message about the last step. */
const lastWords = () => {
  const last = toast.getHistory().at(-1);
  return last && "title" in last ? last.title : undefined;
};
const frame = (x: number, y: number) => ({ x, y, width: 60, height: 45, rotation: 0 });
/** Out of the hidden area it lies over. */
const showMirefold = () => run(c.setFrame("mirefold", frame(400, 20)));
const mirefold = () => c.findMap(ready().set, "mirefold")!.map.frame;

it("a note shown names what its area hid, not the area or the note", () => {
  run(c.updateRegion("oskmark", "the-murkwater", { entityId: "wexley-tarn" }));
  for (const x of ["main", "sandbox"]) {
    run(c.setVisibility({ kind: "region", mapId: "oskmark", regionId: "the-murkwater" }, x, "player")); // prettier-ignore
  }
  vi.runAllTimers();
  expect(said()).toEqual([]);
  run(renewNoteEntry(ready().notes.find((n) => n.id === "wexley-tarn")!));
  vi.runAllTimers();
  expect(said()).toHaveLength(1);
  expect(said()[0]).toMatch(/Lantern Road: .*Eel Path/);
  expect(said()[0]).not.toMatch(/Murkwater|Wexley/);
});

it("an edit made without the check, right after, doesn't lose the warning", () => {
  showMirefold();
  expect(store.run("Rename", c.updateMap("oskmark", { name: "Osk" }))).toBeNull();
  vi.runAllTimers();
  expect(said()).toEqual([
    'After "Edit", players see what was hidden before. Lantern Road: Mirefold.',
  ]);
});

it("undone before the check is done: a next edit doesn't bring the warning back", () => {
  showMirefold();
  void store.undo();
  run(c.updateMap("oskmark", { name: "Osk" }));
  vi.runAllTimers();
  expect(said()).toEqual([]);
});

it("Undo on the warning says so when it can't: something else changed since", async () => {
  await store.openNote(HASKEL);
  showMirefold();
  vi.runAllTimers();
  store.typeNote(HASKEL, `${ready().texts.get(HASKEL)}More.\n`);
  button().onClick();
  expect(mirefold()).toEqual(frame(400, 20));
  expect(ready().texts.get(HASKEL)).toContain("More.");
  expect(lastWords()).toMatch(/^You have done more since/);
});

it("Undo on the warning still works after a note was opened and the change was saved", async () => {
  showMirefold();
  vi.runAllTimers();
  await store.openNote(HASKEL);
  await store.flush();
  button().onClick();
  expect(mirefold()).toEqual(frame(220, 350));
  await vi.waitFor(() => expect(lastWords()).toBe("Undone: Edit"));
});

it("undo and redo say what they show, with the way back", async () => {
  run(c.setFrame("mirefold", frame(400, 20)));
  run(c.setFrame("mirefold", frame(220, 350)));
  vi.runAllTimers();
  vi.mocked(toast.warning).mockClear();
  takeStep(store, "undo");
  await vi.waitFor(() => expect(lastWords()).toBe("Undone: Edit"));
  vi.runAllTimers();
  expect(said()).toHaveLength(1);
  expect(button().label).toBe("Redo");
  button().onClick();
  expect(mirefold()).toEqual(frame(220, 350));
});

it("undone at the top, the warning goes, since nothing is shown any more", async () => {
  showMirefold();
  vi.runAllTimers();
  run(c.updateMap("oskmark", { name: "Osk" }));
  takeStep(store, "undo");
  await vi.waitFor(() => expect(lastWords()).toBe("Undone: Edit"));
  expect(toast.dismiss).not.toHaveBeenCalledWith("warning");
  takeStep(store, "undo");
  await vi.waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith("warning"));
});

describe("names only what players still see (R-131)", () => {
  const hide = (mapId: string) => run(c.setVisibility({ kind: "map", mapId }, "main", "dm"));

  it("the message goes at once when the DM hides what it named", () => {
    showMirefold();
    vi.runAllTimers();
    hide("mirefold");
    vi.advanceTimersByTime(0);
    expect(toast.dismiss).toHaveBeenCalledWith("warning");
    expect(said()).toHaveLength(1);
  });

  it("it comes back, for its full time, when the hiding is undone", async () => {
    showMirefold();
    vi.runAllTimers();
    hide("mirefold");
    vi.advanceTimersByTime(NOTICED_MS - 1000);
    // Others are of messages that only tell something.
    const gone = () => vi.mocked(toast.dismiss).mock.calls.filter(([id]) => id === "warning");
    expect(gone()).toHaveLength(1);
    takeStep(store, "undo");
    await vi.waitFor(() => expect(lastWords()).toBe("Undone: Edit"));
    vi.advanceTimersByTime(0);
    expect(said()).toHaveLength(2);
    expect(said()[1]).toBe(said()[0]);
    // It is about the last change again, so it stays.
    vi.advanceTimersByTime(NOTICED_MS * 2);
    expect(gone()).toHaveLength(1);
    button().onClick();
    await vi.waitFor(() => expect(mirefold()).toEqual(frame(220, 350)));
  });

  it("a warning that was closed, or whose step was taken back, stays away", async () => {
    showMirefold();
    vi.runAllTimers();
    const [, options] = vi.mocked(toast.warning).mock.calls[0];
    options!.onDismiss!({} as never);
    hide("mirefold");
    vi.advanceTimersByTime(0);
    takeStep(store, "undo");
    await vi.waitFor(() => expect(lastWords()).toBe("Undone: Edit"));
    vi.advanceTimersByTime(0);
    expect(said()).toHaveLength(1);
  });

  it("Undo and Redo of the step itself leave one message", async () => {
    showMirefold();
    vi.runAllTimers();
    takeStep(store, "undo");
    await vi.waitFor(() => expect(toast.dismiss).toHaveBeenCalled());
    takeStep(store, "redo");
    await vi.waitFor(() => expect(lastWords()).toBe("Done again: Edit"));
    vi.advanceTimersByTime(1000);
    expect(said()).toHaveLength(2);
  });

  it("a pin keeps its name when another of its note is deleted, or it is changed too", () => {
    const pin = { note: "mossbeck-well", x: 400, y: 380, visibility: "player" as const };
    const first = (s: Parameters<c.Command>[0]) =>
      c.withMap(s, "oskmark", (m) => ({ ...m, pins: [pin, ...m.pins!] }));
    expect(store.run("Add", first)).toBeNull();
    run(c.deleteRegion("oskmark", "the-murkwater"));
    vi.runAllTimers();
    expect(said()[0]).toMatch(/Lantern Road: Mossbeck Well/);
    run(c.deletePin("oskmark", 0));
    vi.advanceTimersByTime(0);
    expect(said()).toHaveLength(1);
    const at = () =>
      c.findMap(ready().set, "oskmark")!.map.pins!.findIndex((p) => p.note === "mossbeck-well");
    run(c.setPinStyle("oskmark", at(), { priority: 5 }));
    vi.advanceTimersByTime(0);
    expect(said()).toEqual([said()[0]]);
    // The exposed one itself: now it goes.
    run(c.deletePin("oskmark", at()));
    vi.advanceTimersByTime(0);
    expect(said()[1]).not.toMatch(/Mossbeck Well/);
  });

  it("the rest stays, in the same message, when only some of it is hidden again", () => {
    run(c.deleteRegion("oskmark", "the-murkwater"));
    vi.runAllTimers();
    expect(said()[0]).toMatch(/Lantern Road: .*Sunken Bell.*Sandbox: .*Sunken Bell/);
    const bell = { kind: "region", mapId: "oskmark", regionId: "sunken-bell" } as const;
    run(c.setVisibility(bell, "main", "dm"));
    vi.advanceTimersByTime(0);
    expect(toast.dismiss).not.toHaveBeenCalled();
    expect(said()).toHaveLength(2);
    expect(said()[1]).toMatch(/Lantern Road: .*Frog Chorus.*Sandbox: .*Sunken Bell/);
    expect(said()[1]).not.toMatch(/Lantern Road: [^.]*Sunken Bell/);
    expect(vi.mocked(toast.warning).mock.calls[1][1]).toMatchObject({ id: "warning" });
    // And it still goes when its time is up.
    vi.advanceTimersByTime(NOTICED_MS);
    expect(toast.dismiss).toHaveBeenCalledWith("warning");
  });

  it("one edit that hides one and shows another again changes the name, for its full time (R-132)", () => {
    const path = { kind: "route", mapId: "oskmark", routeId: "eel-path" } as const;
    run(c.deleteRegion("oskmark", "the-murkwater"));
    vi.runAllTimers();
    run(c.setVisibility(path, "main", "dm"));
    vi.advanceTimersByTime(NOTICED_MS - 1000);
    expect(said()[1]).toMatch(/Lantern Road: .*Frog Chorus.*Sandbox/);
    run((s) => {
      const next = c.setVisibility(path, "main", "player")(s);
      return typeof next === "string"
        ? next
        : setSoundVisibility("oskmark", "frog-chorus", "main", "dm")(next);
    });
    vi.advanceTimersByTime(0);
    expect(said()).toHaveLength(3);
    expect(said()[2]).toMatch(/Lantern Road: .*Eel Path.*Sandbox/);
    expect(said()[2]).not.toMatch(/Lantern Road: [^.]*Frog Chorus/);
    vi.advanceTimersByTime(NOTICED_MS - 1);
    expect(toast.dismiss).not.toHaveBeenCalledWith("warning");
    vi.advanceTimersByTime(1);
    expect(toast.dismiss).toHaveBeenCalledWith("warning");
  });
});

const TALLOWFORD = 'After "Edit", players see what was hidden before. Sandbox: Tallowford.';
const oskmarkFog = (how: "reveal" | "cover") =>
  c.paintFog("sandbox", "oskmark", [[[300, 0], [600, 0], [600, 400], [300, 400]]], how); // prettier-ignore

it("fog painted off a map that was set to be seen names it, and not what else came out", async () => {
  // Part of it still lies under the fog.
  run(c.paintFog("sandbox", "oskmark", [[[300, 0], [450, 0], [450, 400], [300, 400]]], "reveal")); // prettier-ignore
  vi.runAllTimers();
  expect(said()).toEqual([]);
  run(oskmarkFog("reveal"));
  vi.runAllTimers();
  expect(said()).toEqual([TALLOWFORD]);
  button().onClick();
  await vi.waitFor(() => expect(lastWords()).toBe("Undone: Edit"));
  expect(toast.dismiss).toHaveBeenCalledWith("warning");
});

it("so does fog taken off the whole map, and an undo that takes it off", async () => {
  run(c.setMapState("sandbox", "oskmark", "open"));
  vi.runAllTimers();
  expect(said()).toEqual([TALLOWFORD]);
  run(c.setMapState("sandbox", "oskmark", "fogged"));
  vi.mocked(toast.warning).mockClear();
  takeStep(store, "undo");
  await vi.waitFor(() => expect(lastWords()).toBe("Undone: Edit"));
  vi.runAllTimers();
  expect(said()).toEqual([TALLOWFORD.replace("After", "After undoing")]);
  expect(button().label).toBe("Redo");
});

it("fog says nothing of a map that is not set to be seen, or that is found just now", () => {
  run(c.setMapState("sandbox", "tallowford", "unknown"));
  run(oskmarkFog("reveal"));
  run(c.setMapState("sandbox", "tallowford", "open"));
  run(c.setMapState("sandbox", "oskmark", "unknown"));
  run(c.setMapState("sandbox", "oskmark", "open"));
  vi.runAllTimers();
  expect(said()).toEqual([]);
});

it("a sound given to an area that players see", () => {
  run(addSound("oskmark", "sound-9", "audio/frog-chorus.ogg", [[1, 1], [9, 1], [9, 9]])); // prettier-ignore
  run(moveSound("oskmark", "sound-9", "reedmere"));
  vi.runAllTimers();
  expect(said()).toEqual([
    'After "Edit", players see what was hidden before. Lantern Road: Reedmere.',
  ]);
});

describe("the warning is about one change (R-130)", () => {
  const gone = () => vi.mocked(toast.dismiss).mock.calls.some(([id]) => id === "warning");
  const pass = (ms: number) => vi.advanceTimersByTime(ms);
  const next = {
    "another change": () => run(c.updateMap("oskmark", { name: "Osk" })),
    "typing in a note": () => store.typeNote(HASKEL, `${ready().texts.get(HASKEL)}More.\n`),
    "going to another map": () => wentElsewhere(store),
  };

  it("it stays while nothing else is done", () => {
    showMirefold();
    pass(NOTICED_MS * 20);
    expect(said()).toHaveLength(1);
    expect(gone()).toBe(false);
  });

  it.each(Object.entries(next))("%s takes it away", async (_, doIt) => {
    await store.openNote(HASKEL);
    showMirefold();
    pass(NOTICED_MS * 2);
    doIt();
    pass(0);
    expect(gone()).toBe(true);
  });

  it.each(Object.entries(next))("%s right after leaves it up long enough", async (_, doIt) => {
    await store.openNote(HASKEL);
    showMirefold();
    pass(100);
    expect(said()).toHaveLength(1);
    doIt();
    pass(NOTICED_MS - 1000);
    expect(gone()).toBe(false);
    pass(1000);
    expect(gone()).toBe(true);
  });

  it("a change made before it was even said doesn't take it along", () => {
    showMirefold();
    next["another change"]();
    expect(said()).toHaveLength(1);
    pass(NOTICED_MS - 1);
    expect(gone()).toBe(false);
    pass(1);
    expect(gone()).toBe(true);
  });
});
