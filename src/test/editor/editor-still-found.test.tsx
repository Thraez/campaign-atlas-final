/** R-99 on the editor's page: notes found only by search, messages, a narrow window, a sound's name. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import EditorPage from "@/editor/EditorPage";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { noteChoice } from "@/editor/model/noteCommands";
import { soundName } from "@/editor/model/sound";
import { checkSourceTexts } from "@/atlas/content/v2SourceSet";
import { TEST_NOTES, testSet } from "../helpers/editorSet";

vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

const FILES = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  "quessaly/_atlas/world.yaml",
  "skerrow/_atlas/world.yaml",
];
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
let texts: Map<string, string>;
let narrow: { matches: boolean; tell: () => void };

beforeEach(() => {
  texts = new Map(
    FILES.map((p) => [p, fs.readFileSync(path.join("content-next", p), "utf8")] as const),
  );
  narrow = { matches: false, tell: () => {} };
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query.includes("699") && narrow.matches;
    },
    addEventListener: (_: string, fn: () => void) => {
      if (query.includes("699")) narrow.tell = fn;
    },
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
    if (u.pathname.endsWith("/notes")) return Response.json({ notes: TEST_NOTES });
    if (u.pathname.endsWith("/write")) {
      const { files } = JSON.parse(String(init!.body)) as {
        files: { path: string; text: string }[];
      };
      for (const f of files) texts.set(f.path, f.text);
      return Response.json({ files: files.map((f) => ({ path: f.path, hash: hash(f.text) })) });
    }
    return Response.json({ images: [], audio: [], unusableAudio: [], sizes: {} });
  });
});
afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const open = async () => {
  render(
    <>
      <EditorPage />
      <Toaster />
    </>,
  );
  await screen.findByRole("navigation", { name: "Tasks" });
};
const panel = (name: string) => screen.findByRole("region", { name });
const find = async (name: string) => {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", { name: /^Find a map/ });
  fireEvent.change(box, { target: { value: name } });
  await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
};
const click = (name: string | RegExp) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const WORDS = /can still find it by search or a link, though no pin of it is shown to them/;
/** What the files say now a campaign gets of a note. */
const choice = (id: string, campaign: string) => {
  const r = checkSourceTexts(texts);
  if (r.ok === false) throw new Error(r.issues[0].message);
  return noteChoice(
    r.set,
    TEST_NOTES.find((n) => n.id === id)!,
    campaign,
  );
};

it("a pin's settings say its note is still found, for that campaign, and hide it on request", async () => {
  await open();
  await find("haskel-thimbleby");
  await panel("haskel-thimbleby");
  const main = { name: "Set the note to DM only for Lantern Road" };
  // Under fog for the other campaign, which is told apart.
  screen.getByRole("button", { name: "Set the note to DM only for Sandbox" });
  expect(screen.queryByRole("button", main)).toBeNull();
  fireEvent.change(screen.getByLabelText("Lantern Road: who sees it"), { target: { value: "dm" } });
  await screen.findByRole("button", main);
  expect(screen.getAllByText(WORDS)).toHaveLength(2);
  await click(main.name);
  await waitFor(() => expect(screen.queryByRole("button", main)).toBeNull());
  await waitFor(() => expect(choice("haskel-thimbleby", "main")).toBe("dm"));
  expect(choice("haskel-thimbleby", "sandbox")).toBe(
    noteChoice(
      testSet(),
      TEST_NOTES.find((n) => n.id === "haskel-thimbleby")!,
      "sandbox",
    ),
  );
});

it("seen as a campaign, a map names the notes found without their pin, and only for that campaign", async () => {
  const name = "Notes without a pin they see";
  await open();
  await find("Oskmark");
  await panel("Oskmark");
  expect(screen.queryByRole("group", { name })).toBeNull();
  fireEvent.change(screen.getByLabelText("Show what a campaign can see"), {
    target: { value: "main" },
  });
  // The well is in a hidden area.
  const box = await screen.findByRole("group", { name });
  expect(box).toHaveTextContent("They can still find mossbeck-well by search or a link");
  await click("Set mossbeck-well to DM only for Lantern Road");
  await waitFor(() => expect(screen.queryByRole("group", { name })).toBeNull());
  await waitFor(() => expect(choice("mossbeck-well", "main")).toBe("dm"));
});

it("a note on no map is meant to be found by search, so nothing is said of it", () => {
  const loose = { ...TEST_NOTES[0], id: "loose", path: "quessaly/lore/loose.md" };
  const main = campaignVerdicts(testSet(), [...TEST_NOTES, loose], "main");
  expect(main.note("loose")).toBeNull();
  expect(main.searchOnly("loose")).toBe(false);
  expect(main.searchOnly("mossbeck-well")).toBe(true);
});

it("a message goes when the next one comes, but one with an Undo stays for as long as it works", async () => {
  await open();
  await find("haskel-thimbleby");
  await click("Delete pin");
  await screen.findByText("The pin of haskel-thimbleby is deleted. Its note stays.");
  fireEvent.keyDown(window, { key: "s", ctrlKey: true });
  await screen.findByText("Saved.");
  screen.getByText("The pin of haskel-thimbleby is deleted. Its note stays.");
  const message = screen
    .getByText("The pin of haskel-thimbleby is deleted. Its note stays.")
    .closest("li")!;
  fireEvent.click(within(message).getByRole("button", { name: "Undo" }));
  await screen.findByText("Undone: Delete pin");
  await waitFor(() => expect(screen.queryByText("Saved.")).toBeNull());
  await waitFor(() => expect(screen.queryByText(/is deleted\. Its note stays/)).toBeNull());
});

it("on a narrow window it says so, keeps the editor beneath, and lets the DM go on", async () => {
  await open();
  await find("haskel-thimbleby");
  await panel("haskel-thimbleby");
  narrow.matches = true;
  act(() => narrow.tell());
  const said = await screen.findByRole("dialog", { name: "The editor needs a wider screen" });
  // Keys must not reach what can't be seen.
  fireEvent.keyDown(window, { key: "Delete" });
  fireEvent.click(within(said).getByRole("button", { name: "Go on anyway" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await panel("haskel-thimbleby");
  screen.getByRole("button", { name: "Delete pin" });
});

it("a sound is called by its own name, else its area's, else its file's", () => {
  const map = { regions: [{ id: "fen", name: "The Fen", points: [], visibility: "dm" as const }] };
  const sound = { id: "s", regionId: "fen", bed: { src: "audio/reed-whisper.ogg" } };
  expect(soundName(map, sound)).toBe("The Fen");
  expect(soundName(map, { ...sound, name: "Reeds" })).toBe("Reeds");
  expect(soundName({}, sound)).toBe("reed-whisper.ogg");
});
