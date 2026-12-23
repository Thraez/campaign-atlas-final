/** The new editor's page with its panels wired up; the canvas itself is left out. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EditorPage from "@/editor/EditorPage";
import { TEST_NOTES } from "../helpers/editorSet";

vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

const FILES = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  "quessaly/_atlas/world.yaml",
  "skerrow/_atlas/world.yaml",
];

beforeEach(async () => {
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.includes("/source")) {
      return Response.json({
        hosting: "public",
        folders: [],
        files: FILES.map((p) => {
          const text = fs.readFileSync(path.join("content-next", p), "utf8");
          return { path: p, text, hash: createHash("sha256").update(text).digest("hex") };
        }),
      });
    }
    if (url.includes("/notes")) return Response.json({ notes: TEST_NOTES });
    if (url.includes("/keys")) return Response.json({ text: "Nib: k3y\n" });
    return Response.json({ images: [], audio: ["audio/frog-chorus.ogg"], unusableAudio: [] });
  });
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
});
afterEach(() => vi.unstubAllGlobals());

const find = async (name: string) => {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", { name: "Find a map, a note or a task" });
  fireEvent.change(box, { target: { value: name } });
  await act(async () => {
    fireEvent.keyDown(box, { key: "Enter" });
  });
};
const panel = (name: string | RegExp) => screen.findByRole("region", { name });

it("Find opens a map, a placed note's pin, and a note that has none", async () => {
  await find("Oskmark");
  await panel("Oskmark");
  await find("the-lantern-arch");
  await panel("the-lantern-arch");
  screen.getByText("Look");
  await find("saltmeadow");
  screen.getByText(/^Click .* where saltmeadow is\.$/);
});

it("a world's settings and its player keys are reached from the ocean", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Settings of Quessaly" }));
  await panel("World: Quessaly");
  fireEvent.click(screen.getByRole("button", { name: "Player keys" }));
  await panel("Player keys: Quessaly");
  expect((await screen.findByLabelText<HTMLInputElement>("Character name")).value).toBe("Nib");
});

it("a sound given to an area is added, picked, and undone", async () => {
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sound" }).disabled).toBe(true);
  await find("Quessaly");
  fireEvent.click(screen.getByRole("button", { name: "Sound" }));
  await screen.findByRole("option", { name: "frog-chorus.ogg" });
  fireEvent.change(screen.getByLabelText("Sound file"), {
    target: { value: "audio/frog-chorus.ogg" },
  });
  fireEvent.change(screen.getByLabelText("Where it plays"), { target: { value: "saltmeadow" } });
  fireEvent.click(screen.getByRole("button", { name: "Add sound" }));
  await panel("frog-chorus.ogg");
  screen.getByText(/who see Saltmeadow/);
  fireEvent.click(screen.getByRole("button", { name: "Undo: Add sound" }));
  await panel("Quessaly");
});

it("a map's pictures open from its inspector", async () => {
  await find("Oskmark");
  fireEvent.click(screen.getByRole("button", { name: "Its picture" }));
  await panel("Pictures of Oskmark");
  screen.getByText(/use invented maps only/);
});

it("the list of what is on a map opens from the map, and stays while its things are picked", async () => {
  await find("Oskmark");
  fireEvent.click(screen.getByRole("button", { name: "List them all" }));
  await panel("On Oskmark");
  const row = screen.getByRole("button", { name: /^Reedmere/ });
  fireEvent.click(row);
  expect(row.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Change Reedmere" }));
  await panel("Reedmere");
  fireEvent.click(screen.getByRole("button", { name: "Copy area" }));
  await panel("Reedmere copy");
  fireEvent.click(screen.getByRole("button", { name: "Undo: Copy area" }));
  await panel("Oskmark");
});
