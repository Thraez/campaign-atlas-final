/** Help and Earlier versions open over a half-drawn line, and never throw it away (R-73). */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Children, isValidElement, type ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DrawPointsLayer } from "@/editor/canvas/ToolLayers";
import EditorPage from "@/editor/EditorPage";
import { TEST_NOTES } from "../helpers/editorSet";

type Drawing = Parameters<typeof DrawPointsLayer>[0];
/** The line or shape the canvas was last given. */
const canvas = vi.hoisted((): { drawing?: unknown } => ({}));
vi.mock("@/atlas/canvas/AtlasCanvas", () => ({
  AtlasCanvas: ({ children }: { children: ReactNode }) => {
    canvas.drawing = Children.toArray(children).find(
      (c) => isValidElement(c) && c.type === DrawPointsLayer,
    );
    return null;
  },
}));
const drawing = () => (canvas.drawing as { props: Drawing } | undefined)?.props;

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
    return Response.json({ files: [], images: [], audio: [], unusableAudio: [] });
  });
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
  await find("Oskmark");
  await find("Draw route");
  for (const p of [
    [10, 10],
    [20, 30],
    [40, 30],
  ] as const) {
    act(() => drawing()!.onPoints([...drawing()!.points, [...p]]));
  }
  expect(drawing()!.points).toHaveLength(3);
});
afterEach(() => vi.unstubAllGlobals());

async function find(name: string) {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", {
    name: "Find a map, an area, a note or a task",
  });
  fireEvent.change(box, { target: { value: name } });
  await act(async () => {
    fireEvent.keyDown(box, { key: "Enter" });
  });
}
const panel = (name: string) => screen.findByRole("region", { name });
const press = (key: string, more: object = {}) => fireEvent.keyDown(window, { key, ...more });

it("the question mark shows the keys while the line stays, and Esc goes back to it", async () => {
  press("?");
  await panel("Keys and help");
  expect(drawing()!.points).toHaveLength(3);
  // The keys it lists work on the line meanwhile.
  press("z", { ctrlKey: true });
  expect(drawing()!.points).toHaveLength(2);
  press("Escape");
  await panel("Draw route");
  expect(drawing()!.points).toHaveLength(2);
  press("Escape");
  expect(drawing()).toBeUndefined();
});

it("Earlier versions keeps it too, from the help, its own button and Saved", async () => {
  press("?");
  fireEvent.click(
    within(await panel("Keys and help")).getByRole("button", { name: /earlier versions/i }),
  );
  const close = async () => {
    const versions = await panel("Earlier versions");
    fireEvent.click(within(versions).getByRole("button", { name: /close/i }));
    await panel("Draw route");
    expect(drawing()!.points).toHaveLength(3);
  };
  await close();
  fireEvent.click(screen.getByRole("button", { name: "Saved" }));
  await close();
  const task = (name: string) =>
    within(screen.getByRole("navigation", { name: "Tasks" })).getByRole("button", { name });
  fireEvent.click(task("Earlier versions"));
  await close();
  fireEvent.click(task("Earlier versions"));
  await panel("Earlier versions");
  fireEvent.click(task("Draw route"));
  await panel("Draw route");
  expect(drawing()!.points).toHaveLength(3);
});

it("the task's own button goes back to the line, and another task closes the help", async () => {
  const task = (name: string) =>
    within(screen.getByRole("navigation", { name: "Tasks" })).getByRole("button", { name });
  press("?");
  await panel("Keys and help");
  fireEvent.click(task("Draw route"));
  await panel("Draw route");
  expect(drawing()!.points).toHaveLength(3);
  press("?");
  fireEvent.click(task("Hide area"));
  await panel("Hide area");
});

it("under Earlier versions Undo and Enter leave the line alone", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Saved" }));
  await panel("Earlier versions");
  press("z", { ctrlKey: true });
  expect(drawing()!.points).toHaveLength(3);
  press("Enter");
  await panel("Earlier versions");
  expect(drawing()!.points).toHaveLength(3);
  press("Escape");
  await panel("Draw route");
  press("z", { ctrlKey: true });
  expect(drawing()!.points).toHaveLength(2);
});
