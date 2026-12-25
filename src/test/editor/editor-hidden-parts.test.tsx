/** The list of hidden parts (R-118), in a note and of a world, in the real page, store and routes. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import yaml from "js-yaml";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { EditorApi } from "@/editor/api";
import EditorPage from "@/editor/EditorPage";
import { editorServer } from "@/test/helpers/editorServer";

const current = vi.hoisted(() => ({ api: null as unknown }));
vi.mock("@/editor/api", async (original) => ({
  ...(await original<object>()),
  editorApi: new Proxy(
    {},
    { get: (_, key) => (current.api as Record<PropertyKey, unknown>)[key] },
  ) as EditorApi,
}));
vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

const HASKEL = "quessaly/npcs/haskel-thimbleby.md";
const GILDA = "quessaly/npcs/gilda-moth.md";
let server: ReturnType<typeof editorServer>;

const hosting = (value: "public" | "private") => {
  const file = path.join(server.root, "atlas.next.config.json");
  const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify({ ...cfg, hosting: value }));
};
beforeEach(() => {
  server = editorServer();
  current.api = server.api;
  server.put(
    HASKEL,
    `${server.read(HASKEL)}\n%%He owes the miller.%%\n\n%%He hears [[The Ninth Lantern]] at night.%%\n\n\`%%code%%\`\n`,
  );
  vi.stubGlobal("fetch", async () => Response.json({ text: "Ada Quill: invented-key\n" }));
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await server.close();
});

const click = (name: string | RegExp, within_: Pick<typeof screen, "getByRole"> = screen) => {
  const b = within_.getByRole("button", { name });
  fireEvent.mouseDown(b);
  fireEvent.click(b);
};
const saved = () =>
  waitFor(() => expect(screen.getByText("Saved")).toBeTruthy(), { timeout: 5000 });
const kept = () =>
  (yaml.load(server.read("quessaly/_atlas/world.yaml")) as { hiddenParts?: object }).hiddenParts;
const list = () => screen.getByRole("region", { name: "Hidden parts" });
const rowOf = (words: string) =>
  within(within(list()).getByText(new RegExp(words)).closest("li") as HTMLElement);
const tickOf = (words: string) => rowOf(words).getByRole<HTMLInputElement>("checkbox");

async function open(task: string) {
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
  click(task);
}

it("a tick is one step: kept without the text, undone, and never written in the note", async () => {
  await open("Hidden parts");
  const before = server.read(HASKEL);
  expect(tickOf("owes the miller").checked).toBe(false);
  expect(rowOf("^code$").queryByRole("checkbox")).toBeNull();
  fireEvent.click(tickOf("owes the miller"));
  expect(tickOf("owes the miller").checked).toBe(true);
  await saved();
  const [[note, choices]] = Object.entries(kept()!);
  expect(note).toBe("haskel-thimbleby");
  expect(Object.values(choices as object)).toEqual(["everyone"]);
  expect(server.read("quessaly/_atlas/world.yaml")).not.toContain("miller");
  expect(server.read(HASKEL)).toBe(before);
  click(/^Undo: Show a hidden part/);
  expect(tickOf("owes the miller").checked).toBe(false);
  await saved();
  expect(kept()).toBeUndefined();
});

it("in the note: what players read follows the tick, and a link they can't follow is said", async () => {
  await open("Write note");
  click(/^Haskel Thimbleby/);
  await screen.findByRole("region", { name: "Haskel Thimbleby" });
  click("Preview");
  fireEvent.change(screen.getByLabelText("Read it as"), { target: { value: "main" } });
  const preview = () => screen.getByTestId("note-preview").textContent!;
  expect(preview()).not.toMatch(/miller|at night/);
  const boxes = screen.getAllByRole<HTMLInputElement>("checkbox", { name: "Players see this" });
  expect(boxes).toHaveLength(2);
  fireEvent.click(boxes[1]);
  expect(preview()).toContain("He hears … at night.");
  expect(preview()).not.toContain("miller");
  expect(screen.getByText(/get this note but not The Ninth Lantern/)).toBeTruthy();
});

it("warns beside a ticked part that says a hidden name, and not once the tick is off", async () => {
  server.put(
    GILDA,
    `${server.read(GILDA)}\n%%She sold The Ninth Lantern.%%\n\n%%She fears Zorvane Kell.%%\n\n%%She fears [[The Ninth Lantern]].%%\n`,
  );
  // One that only the vault has: the server knows it.
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(
      url.includes("hidden-names") ? { names: { main: ["Zorvane Kell"] } } : { text: "" },
    ),
  );
  await open("Hidden parts");
  expect(rowOf("sold The Ninth").queryByRole("alert")).toBeNull();
  fireEvent.click(tickOf("sold The Ninth"));
  expect(rowOf("sold The Ninth").getByRole("alert").textContent).toMatch(
    /says "The Ninth Lantern", which players don't get\. You can't publish/,
  );
  fireEvent.click(tickOf("fears Zorvane"));
  await waitFor(() =>
    expect(rowOf("fears Zorvane").getByRole("alert").textContent).toContain('"Zorvane Kell"'),
  );
  // Players read "…" there.
  fireEvent.click(tickOf("fears \\[\\["));
  expect(rowOf("fears \\[\\[").queryByRole("alert")).toBeNull();
  fireEvent.click(tickOf("sold The Ninth"));
  expect(rowOf("sold The Ninth").queryByRole("alert")).toBeNull();
  await saved();
});

it("a text that changed loses its tick, and the list says so until it is told to forget", async () => {
  await open("Hidden parts");
  fireEvent.click(tickOf("owes the miller"));
  await saved();
  cleanup();
  server.put(HASKEL, server.read(HASKEL).replace("owes the miller", "robbed the miller"));
  await open("Hidden parts");
  expect(tickOf("robbed the miller").checked).toBe(false);
  expect(screen.getByText(/A part you had ticked here changed or is gone/)).toBeTruthy();
  fireEvent.change(within(list()).getByLabelText("Show"), { target: { value: "changed" } });
  expect(screen.getByText(/A part you had ticked here changed or is gone/)).toBeTruthy();
  click("Forget the old tick of Haskel Thimbleby");
  expect(screen.queryByText(/A part you had ticked/)).toBeNull();
  await saved();
  expect(kept()).toBeUndefined();
});

it("one character: refused while the atlas is public, else chosen before the tick", async () => {
  await open("Hidden parts");
  await waitFor(() =>
    expect(screen.getByText(/The atlas is public on the internet, so/)).toBeTruthy(),
  );
  expect(rowOf("owes the miller").queryByRole("option", { name: "Only Ada Quill" })).toBeNull();
  cleanup();
  hosting("private");
  await open("Hidden parts");
  await screen.findAllByRole("option", { name: "Only Ada Quill" });
  const who = () => rowOf("owes the miller").getByRole<HTMLSelectElement>("combobox");
  fireEvent.change(who(), { target: { value: "for Ada Quill" } });
  expect(tickOf("owes the miller").checked).toBe(false);
  await saved();
  expect(kept()).toBeUndefined();
  fireEvent.click(tickOf("owes the miller"));
  await saved();
  expect(Object.values(Object.values(kept()!)[0])).toEqual([{ for: "Ada Quill" }]);
  // Made public again: nobody gets it, and the list says why.
  cleanup();
  hosting("public");
  await open("Hidden parts");
  expect(rowOf("owes the miller").getByRole("alert").textContent).toMatch(/^Nobody gets it\./);
});

it("several hundred parts: found by a word and by note, a page at a time", async () => {
  const many = Array.from({ length: 400 }, (_, i) => `%%Lamp number ${i}.%%`).join("\n\n");
  server.put(GILDA, `${server.read(GILDA)}\n${many}\n`);
  await open("Hidden parts");
  const boxes = () => within(list()).queryAllByRole("checkbox");
  expect(boxes()).toHaveLength(50);
  expect(screen.getByText("403 parts, 0 ticked")).toBeTruthy();
  click("Show more (353 left)");
  expect(boxes()).toHaveLength(100);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "number 399" } });
  expect(boxes()).toHaveLength(1);
  // What is ticked under "Not ticked" stays under the keyboard until the filter changes.
  fireEvent.change(within(list()).getByLabelText("Show"), { target: { value: "hidden" } });
  fireEvent.click(tickOf("number 399"));
  expect(tickOf("number 399").checked).toBe(true);
  fireEvent.change(within(list()).getByLabelText("Show"), { target: { value: "shown" } });
  expect(boxes()).toHaveLength(1);
  fireEvent.change(within(list()).getByLabelText("Show"), { target: { value: "all" } });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  fireEvent.change(within(list()).getByLabelText("Note"), {
    target: { value: "haskel-thimbleby" },
  });
  expect(boxes()).toHaveLength(2);
});

it("a note that is deleted takes its ticks along", async () => {
  await open("Hidden parts");
  fireEvent.click(tickOf("owes the miller"));
  click("Haskel Thimbleby", within(list()));
  await screen.findByRole("region", { name: "Haskel Thimbleby" });
  click("Delete note");
  click("Delete note", within(await screen.findByRole("alertdialog")));
  await waitFor(() => expect(server.has(HASKEL)).toBe(false), { timeout: 5000 });
  await saved();
  expect(kept()).toBeUndefined();
});
