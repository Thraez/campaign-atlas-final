/** R-119: "Hide the note too" under the Fog panel's message, on the invented test world. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, expect, it, vi } from "vitest";
import EditorPage from "@/editor/EditorPage";
import type { EditorNote } from "@/editor/api";
import * as cmd from "@/editor/model/commands";
import { hideChoices, stillWritten } from "@/editor/model/hideToo";
import { noteChoice, setNoteSeen } from "@/editor/model/noteCommands";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { checkSourceTexts } from "@/atlas/content/v2SourceSet";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

/** Oskmark lies inside the fogged map, and players have the note "Oskmark". */
const fogged = () => runCommand(testSet(), cmd.setMapState("main", "quessaly-world", "fogged"));
const NOTES: EditorNote[] = TEST_NOTES.map((n) =>
  n.id === "oskmark" ? { ...n, title: "Oskmark" } : n,
);
const oskmark = NOTES.find((n) => n.id === "oskmark")!;
const read = async () => "Nothing to see.";

it("offers to hide the note, also a synced one with a choice of its own, for that campaign only", async () => {
  const notes = NOTES.map((n) => (n === oskmark ? { ...n, synced: true } : n));
  const set = runCommand(fogged(), setNoteSeen(oskmark, "sandbox", true));
  const [choice] = hideChoices(set, notes, "main");
  expect(choice.name).toBe("oskmark");
  expect(campaignVerdicts(choice.after!, notes, "main").collisions).toEqual([]);
  expect(noteChoice(choice.after!, oskmark, "main")).toBe("dm");
  expect(noteChoice(choice.after!, oskmark, "sandbox")).toBe("player");
  expect(await stillWritten(choice.after!, notes, "main", choice.words!, read)).toBeNull();
});

it("offers nothing when hiding one note would not be enough", () => {
  const twice = NOTES.map((n) => (n.id === "gilda-moth" ? { ...n, aliases: ["oskmark"] } : n));
  expect(hideChoices(fogged(), twice, "main")[0].after).toBeUndefined();
  // Already hidden here: what clashes now is not a note.
  const hidden = runCommand(fogged(), setNoteSeen(oskmark, "main", false));
  const pinned = runCommand(
    hidden,
    cmd.addRegion(
      "skerrow-isles",
      "r1",
      "Oskmark",
      [
        [1, 1],
        [9, 1],
        [9, 9],
      ],
      new Set(),
    ),
  );
  const [choice] = hideChoices(pinned, NOTES, "main");
  expect(choice.name).toBe("oskmark");
  expect(choice.note).toBeUndefined();
});

it("says where players would still read the name, in another note or on a map", async () => {
  const [choice] = hideChoices(fogged(), NOTES, "main");
  const says = (text: string) => async (n: EditorNote) => (n.id === "gilda-moth" ? text : "");
  const where = (text: string) =>
    stillWritten(choice.after!, NOTES, "main", choice.words!, says(text));
  expect(await where("She left **Osk**mark at dawn.")).toBe('the note "gilda-moth"');
  // Not what players don't read, nor a link to the note that is being hidden.
  expect(await where("%% Oskmark %%\nSee [[oskmark]].")).toBeNull();
  const labelled = runCommand(
    choice.after!,
    cmd.addRegion(
      "skerrow-isles",
      "road",
      "Road to Oskmark",
      [
        [1, 1],
        [9, 1],
        [9, 9],
      ],
      new Set(),
    ),
  );
  expect(await stillWritten(labelled, NOTES, "main", choice.words!, read)).toContain("the map");
});

const FILES = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  "quessaly/_atlas/world.yaml",
  "skerrow/_atlas/world.yaml",
];
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("one click hides the note and clears the message; Undo brings both back", async () => {
  const texts = new Map(
    FILES.map((p) => [p, fs.readFileSync(path.join("content-next", p), "utf8")] as const),
  );
  texts.set(
    "_atlas/campaigns/main.yaml",
    texts
      .get("_atlas/campaigns/main.yaml")!
      .replace(/quessaly-world:\r?\n\s+state: open/, "quessaly-world:\n    state: fogged"),
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const u = new URL(url, "http://localhost");
    if (u.pathname.endsWith("/source")) {
      const files = [...texts].map(([p, text]) => ({ path: p, text, hash: hash(text) }));
      return Response.json({ hosting: "public", testWorld: true, folders: [], files });
    }
    if (u.pathname.endsWith("/notes")) return Response.json({ notes: NOTES });
    if (u.pathname.endsWith("/note")) return Response.json({ text: "A town.", hash: "x" });
    if (u.pathname.endsWith("/write")) {
      const { files } = JSON.parse(String(init!.body)) as {
        files: { path: string; text: string }[];
      };
      for (const f of files) texts.set(f.path, f.text);
      return Response.json({ files: files.map((f) => ({ path: f.path, hash: hash(f.text) })) });
    }
    return Response.json({ images: [], audio: [], unusableAudio: [], sizes: {} });
  });
  const seen = () => {
    const r = checkSourceTexts(texts);
    if (r.ok === false) throw new Error(r.issues[0].message);
    return noteChoice(r.set, oskmark, "main");
  };

  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
  fireEvent.change(screen.getByLabelText("Show what a campaign can see"), {
    target: { value: "main" },
  });
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", { name: /^Find a map/ });
  fireEvent.change(box, { target: { value: "Quessaly" } });
  await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  fireEvent.click(screen.getByRole("button", { name: "Fog" }));
  const button = await screen.findByRole("button", { name: "Hide the note too" });
  await act(async () => void fireEvent.click(button));
  expect(screen.queryByText(/Publishing stops until/)).toBeNull();
  await waitFor(() => expect(seen()).toBe("dm"));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Undo/ })));
  expect(await screen.findByRole("button", { name: "Hide the note too" })).toBeTruthy();
  expect(screen.getByText(/Publishing stops until/)).toBeTruthy();
  await waitFor(() => expect(seen()).toBe("player"));
});
