// @vitest-environment node
/** The editor tells the DM what an edit shows to players, with an Undo. */
import fs from "node:fs";
import path from "node:path";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EditorApi } from "@/editor/api";
import * as c from "@/editor/model/commands";
import { warnNewlyShown } from "@/editor/shell/warnNewlyShown";
import { EditorStore } from "@/editor/store";

const PATHS = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  "quessaly/_atlas/world.yaml",
  "skerrow/_atlas/world.yaml",
];
const api = {
  source: async () => ({
    hosting: "public",
    folders: ["quessaly", "skerrow"],
    files: PATHS.map((p) => ({
      path: p,
      text: fs.readFileSync(path.join("content-next", p), "utf8"),
      hash: p,
    })),
  }),
  notes: async () => [],
  write: async () => [],
} as unknown as EditorApi;

let store: EditorStore;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(toast, "warning").mockReturnValue(1);
  store = new EditorStore(api, async () => "img");
  await store.load();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const run = (command: c.Command) => {
  const before = store.getState();
  expect(store.run("Edit", command)).toBeNull();
  warnNewlyShown(store, before);
};
const frame = (x: number, y: number) => ({ x, y, width: 60, height: 45, rotation: 0 });

it("names what an edit shows, per campaign, and Undo takes it back", () => {
  run(c.setFrame("mirefold", frame(400, 20)));
  vi.runAllTimers();
  expect(toast.warning).toHaveBeenCalledOnce();
  const [text, options] = vi.mocked(toast.warning).mock.calls[0];
  // Under sandbox's fog, so only main sees it.
  expect(text).toBe('After "Edit", players see what was hidden before. Lantern Road: Mirefold.');
  (options!.action as unknown as { onClick: () => void }).onClick();
  const s = store.getState();
  if (s.status !== "ready") throw new Error(s.status);
  expect(c.findMap(s.set, "mirefold")!.map.frame).toEqual(frame(220, 350));
});

it("says nothing when nothing more is shown, or when a map is opened on purpose", () => {
  run(c.updateMap("oskmark", { name: "Osk" }));
  // Hookhaven, inside it, was set to be seen and comes along.
  run(c.setMapState("sandbox", "skerrow-isles", "open"));
  vi.runAllTimers();
  expect(toast.warning).not.toHaveBeenCalled();
});

it("follows the edit: a next edit doesn't lose it, an undo drops it", () => {
  run(c.setFrame("mirefold", frame(400, 20)));
  expect(toast.warning).not.toHaveBeenCalled();
  run(c.updateMap("oskmark", { name: "Osk" }));
  expect(toast.warning).toHaveBeenCalledOnce();
  vi.runAllTimers();
  expect(toast.warning).toHaveBeenCalledOnce();

  run(c.setFrame("mirefold", frame(220, 350)));
  vi.runAllTimers();
  run(c.setFrame("mirefold", frame(400, 20)));
  void store.undo();
  vi.runAllTimers();
  expect(toast.warning).toHaveBeenCalledOnce();
});
