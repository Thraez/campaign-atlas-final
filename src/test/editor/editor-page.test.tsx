/** The new editor's page with its panels wired up; the canvas itself is left out. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapTree } from "@/atlas/ocean/mapTree";
import EditorPage from "@/editor/EditorPage";
import { TEST_NOTES } from "../helpers/editorSet";

/** The maps the canvas was last given. */
const drawn = vi.hoisted((): { tree?: MapTree; roam?: boolean } => ({}));
vi.mock("@/atlas/canvas/AtlasCanvas", () => ({
  AtlasCanvas: ({ tree, roam }: { tree: MapTree; roam?: boolean }) => {
    drawn.tree = tree;
    drawn.roam = roam;
    return null;
  },
}));

const FILES = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  "quessaly/_atlas/world.yaml",
  "skerrow/_atlas/world.yaml",
];

/** A note on no map. */
const NO_PLACE = {
  ...TEST_NOTES[0],
  id: "odd-fennick",
  title: "odd-fennick",
  path: "quessaly/npcs/odd-fennick.md",
};
/** Another. */
const NOWHERE = {
  ...NO_PLACE,
  id: "wexley-tarn",
  title: "wexley-tarn",
  path: "quessaly/npcs/wexley-tarn.md",
};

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
    if (url.includes("/notes")) return Response.json({ notes: [...TEST_NOTES, NO_PLACE, NOWHERE] });
    if (url.includes("/keys")) return Response.json({ text: "Nib: k3y\n" });
    return Response.json({ images: [], audio: ["audio/frog-chorus.ogg"], unusableAudio: [] });
  });
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  // The chosen campaign is kept there.
  localStorage.clear();
});

it("lets the DM work far out at sea (R-123)", () => {
  expect(drawn.roam).toBe(true);
});

const find = async (name: string) => {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", {
    name: "Find a map, an area, a note, a secret or a task",
  });
  fireEvent.change(box, { target: { value: name } });
  await act(async () => {
    fireEvent.keyDown(box, { key: "Enter" });
  });
};
const findToPlace = async (name: string) => {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", { name: /^Find a map/ });
  fireEvent.change(box, { target: { value: name } });
  await act(async () => {
    fireEvent.click(screen.getByRole("option", { name: new RegExp(`^Place ${name}`) }));
  });
};
const panel = (name: string | RegExp) => screen.findByRole("region", { name });

it("Find opens a map, a placed note's pin, and a note that has none", async () => {
  await find("Oskmark");
  await panel("Oskmark");
  await find("the-lantern-arch");
  await panel("the-lantern-arch");
  screen.getByText("Look");
  // One on no map opens to read, and "Place" is a second entry.
  await find("odd-fennick");
  await panel("odd-fennick");
  expect(screen.queryByText(/^Click .* where/)).toBeNull();
  await findToPlace("odd-fennick");
  screen.getByText(/^Click .* where odd-fennick is\.$/);
});

it("Find goes to the area of a note without a pin, and to the map a note is the story of", async () => {
  await find("saltmeadow");
  await panel("Saltmeadow");
  expect(where().textContent).toContain("Quessaly");
  screen.getByRole("button", { name: "Delete area" });
  // The map itself has the same name; this is the note.
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", {
    name: "Find a map, an area, a note, a secret or a task",
  });
  fireEvent.change(box, { target: { value: "oskmark" } });
  fireEvent.click(screen.getByRole("option", { name: "oskmark Note on a map" }));
  await panel("Oskmark");
  expect(where().textContent).toContain("Oskmark");
  expect(screen.queryByText(/^Click .* where/)).toBeNull();
});

it("Find opens an area by its name, on its own map, picked", async () => {
  await find("reedmere");
  await panel("Reedmere");
  expect(where().textContent).toContain("Oskmark");
  screen.getByRole("button", { name: "Delete area" });
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", { name: /^Find a map/ });
  fireEvent.change(box, { target: { value: "saltmeadow" } });
  screen.getByRole("option", { name: "Saltmeadow Area on Quessaly" });
});

it("a world's settings and its player keys are reached from the ocean", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Settings of Quessaly" }));
  await panel("World: Quessaly");
  fireEvent.click(screen.getByRole("button", { name: "Player keys" }));
  await panel("Player keys: Quessaly");
  expect((await screen.findByLabelText<HTMLInputElement>("Character name")).value).toBe("Nib");
});

it("a sound given to an area is added, picked, and undone", async () => {
  await find("Quessaly");
  fireEvent.click(screen.getByRole("button", { name: "Sound" }));
  await screen.findByRole("option", { name: "frog-chorus.ogg" });
  fireEvent.change(screen.getByLabelText("Sound file"), {
    target: { value: "audio/frog-chorus.ogg" },
  });
  fireEvent.change(screen.getByLabelText("Where it plays"), { target: { value: "saltmeadow" } });
  fireEvent.click(screen.getByRole("button", { name: "Add sound" }));
  await panel("Saltmeadow");
  screen.getByText(/who see Saltmeadow/);
  fireEvent.click(screen.getByRole("button", { name: "Undo: Add sound" }));
  await panel("Quessaly");
});

it("a map's pictures open from its inspector", async () => {
  await find("Oskmark");
  fireEvent.click(screen.getByRole("button", { name: "Its picture" }));
  await panel("Pictures of Oskmark");
  screen.getByText(/files of this atlas are public/);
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

it("a pin deleted without a question says so, with a way back", async () => {
  const { toast } = await import("sonner");
  const { Toaster } = await import("@/components/ui/sonner");
  render(<Toaster />);
  toast.dismiss();
  await find("the-lantern-arch");
  await panel("the-lantern-arch");
  fireEvent.click(screen.getByRole("button", { name: "Delete pin" }));
  await screen.findByText("The pin of the-lantern-arch is deleted. Its note stays.");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await screen.findByText("Undone: Delete pin");
  // It stays to be read: it doesn't go with the message whose button was pressed. A message
  // that is leaving is marked at once, and only taken off the page a moment later.
  const said = screen.getByText("Undone: Delete pin").closest("[data-sonner-toast]");
  expect(said).toHaveAttribute("data-removed", "false");
  // Then only the one at the top is left, with nothing to undo.
  const undo = () => screen.getByRole<HTMLButtonElement>("button", { name: "Undo" });
  await waitFor(() => expect(undo().disabled).toBe(true));
});

const task = (name: string) =>
  within(screen.getByRole("navigation", { name: "Tasks" })).getByRole("button", { name });
const where = () => screen.getByRole("navigation", { name: "Where you are" });
const details = () => screen.getByRole("complementary", { name: "Details" });

it.each(["Draw route", "Hide area", "Fog", "Sound"])(
  "%s starts on the ocean, asks which map, and goes on there",
  async (name) => {
    fireEvent.click(task(name));
    const asks = await panel(name);
    within(asks).getByText("On which map?");
    expect(task(name).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(asks).getByRole("button", { name: "Tallowford" }));
    await waitFor(() => expect(screen.queryByText("On which map?")).toBeNull());
    await panel(name);
    expect(where().textContent).toContain("Tallowford");
  },
);

it("On this map asks which map on the ocean, and lists what is on it", async () => {
  fireEvent.click(task("On this map"));
  const asks = await panel("On this map");
  fireEvent.click(within(asks).getByRole("button", { name: "Tallowford" }));
  await panel("On Tallowford");
  expect(task("On this map").getAttribute("aria-pressed")).toBe("true");
});

it("a world with maps on it can't be deleted, and says why", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Settings of Quessaly" }));
  await panel("World: Quessaly");
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Delete world" });
  expect(button.disabled).toBe(true);
  screen.getByText(/^It still has \d+ maps/);
});

it("the question which map goes away with its task, or with Escape", async () => {
  fireEvent.click(task("Fog"));
  await screen.findByText("On which map?");
  fireEvent.click(task("Fog"));
  expect(screen.queryByText("On which map?")).toBeNull();
  fireEvent.click(task("Fog"));
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByText("On which map?")).toBeNull();
});

it("Place pin asks which map on the ocean, and keeps the note already picked", async () => {
  await findToPlace("odd-fennick");
  const asks = await panel("Place odd-fennick");
  fireEvent.click(within(asks).getByRole("button", { name: "Tallowford" }));
  await screen.findByText("Click Tallowford where odd-fennick is.");
});

it("Ctrl+Z on a list just changed undoes that, and leaves text to its field", async () => {
  await find("Oskmark");
  const who = () => screen.getByLabelText<HTMLSelectElement>("Lantern Road: who sees it");
  who().focus();
  fireEvent.change(who(), { target: { value: "dm" } });
  expect(who().value).toBe("dm");
  fireEvent.keyDown(screen.getByLabelText("Name"), { key: "z", ctrlKey: true });
  expect(who().value).toBe("dm");
  fireEvent.keyDown(who(), { key: "z", ctrlKey: true });
  await waitFor(() => expect(who().value).toBe("player"));
});

it("the top bar says whose players don't get the map on screen", async () => {
  await find("Quessaly");
  expect(where().textContent).not.toContain("Hidden");
  await find("Brindlecross");
  await waitFor(() => expect(where().textContent).toContain("Hidden from Sandbox"));
  // Still there with a tool open, and gone when the chosen campaign sees the map.
  fireEvent.click(task("Fog"));
  expect(where().textContent).toContain("Hidden from Sandbox");
  const show = screen.getByLabelText("Show what a campaign can see");
  fireEvent.change(show, { target: { value: "main" } });
  expect(where().textContent).not.toContain("Hidden");
  fireEvent.change(show, { target: { value: "" } });
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.change(await screen.findByLabelText("Lantern Road: who sees it"), {
    target: { value: "dm" },
  });
  await waitFor(() => expect(where().textContent).toContain("Hidden from players"));
});

it("a map that was placed is picked, and can be opened", async () => {
  await find("Tallowford");
  fireEvent.click(screen.getByRole("button", { name: "Move, resize or turn it" }));
  fireEvent.click(await screen.findByRole("button", { name: "Done" }));
  const placed = await panel("Tallowford");
  expect(where().textContent).not.toContain("Tallowford");
  fireEvent.click(within(placed).getByRole("button", { name: "Open this map" }));
  await waitFor(() => expect(where().textContent).toContain("Tallowford"));
  expect(screen.queryByRole("button", { name: "Open this map" })).toBeNull();
});

it("the keyboard's place comes back after Find, and is never lost to a delete", async () => {
  const button = screen.getByRole("button", { name: /^Find/ });
  button.focus();
  fireEvent.click(button);
  fireEvent.keyDown(await screen.findByRole("combobox"), { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(button));
  await find("the-lantern-arch");
  const gone = screen.getByRole("button", { name: "Delete pin" });
  gone.focus();
  fireEvent.click(gone);
  await waitFor(() => expect(document.activeElement).toBe(details()));
});

it("deleting a campaign asks, says so, and gives the keyboard a place", async () => {
  const { Toaster } = await import("@/components/ui/sonner");
  render(<Toaster />);
  fireEvent.click(task("Campaigns"));
  const button = await screen.findByRole("button", { name: "Delete Sandbox" });
  button.focus();
  fireEvent.click(button);
  fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
  await waitFor(() => expect(document.activeElement).toBe(button));
  fireEvent.click(button);
  fireEvent.click(await screen.findByRole("button", { name: "Delete campaign" }));
  await screen.findByText("Sandbox is deleted. Your maps and notes stay.");
  await waitFor(() => expect(document.activeElement).toBe(details()));
});

it("the Undo in a message about a delete never takes back something done later", async () => {
  const { toast } = await import("sonner");
  const { Toaster } = await import("@/components/ui/sonner");
  render(<Toaster />);
  toast.dismiss();
  await find("the-lantern-arch");
  fireEvent.click(await screen.findByRole("button", { name: "Delete pin" }));
  await screen.findByText(/^The pin of the-lantern-arch is deleted/);
  const who = () => screen.getByLabelText<HTMLSelectElement>("Lantern Road: who sees it");
  fireEvent.change(who(), { target: { value: "dm" } });
  // It can't, so it is gone.
  await waitFor(() => expect(screen.queryByText(/^The pin of the-lantern-arch is/)).toBeNull());
  expect(who().value).toBe("dm");
  screen.getByRole("button", { name: "Undo: Change who sees the map" });
});

it("the Undo in a message about a delete leaves a name alone that the click on it saved", async () => {
  const { toast } = await import("sonner");
  const { Toaster } = await import("@/components/ui/sonner");
  render(<Toaster />);
  toast.dismiss();
  await find("the-lantern-arch");
  fireEvent.click(await screen.findByRole("button", { name: "Delete pin" }));
  const words = await screen.findByText(/^The pin of the-lantern-arch is deleted/);
  const message = words.closest<HTMLElement>("[data-sonner-toast]")!;
  const undo = within(message).getByRole("button", { name: "Undo" });
  const name = screen.getByLabelText<HTMLInputElement>("Name");
  name.focus();
  fireEvent.change(name, { target: { value: "Quessaly Coast" } });
  // Mouse down on the button leaves the field, which saves the name; the click
  // then lands on a message that is fading out.
  act(() => name.blur());
  screen.getByRole("button", { name: "Undo: Rename map" });
  fireEvent.click(undo);
  await screen.findByText(/^You have done more since/);
  screen.getByRole("button", { name: "Undo: Rename map" });
  expect(name.value).toBe("Quessaly Coast");
  await waitFor(() => expect(message.isConnected).toBe(false));
});

it("a double click on the Undo in a message takes back one step", async () => {
  const { toast } = await import("sonner");
  const { Toaster } = await import("@/components/ui/sonner");
  render(<Toaster />);
  toast.dismiss();
  await find("the-lantern-arch");
  const who = () => screen.findByLabelText<HTMLSelectElement>("Lantern Road: who sees it");
  fireEvent.change(await who(), { target: { value: "dm" } });
  const before = screen.getByRole("button", { name: /^Undo: / }).getAttribute("aria-label")!;
  fireEvent.click(screen.getByRole("button", { name: "Delete pin" }));
  const words = await screen.findByText(/^The pin of the-lantern-arch is deleted/);
  const message = words.closest<HTMLElement>("[data-sonner-toast]")!;
  const undo = within(message).getByRole("button", { name: "Undo" });
  fireEvent.click(undo);
  fireEvent.click(undo);
  await screen.findByText("Undone: Delete pin");
  await waitFor(() => expect(message.isConnected).toBe(false));
  // The step before the delete is still done, and nothing says otherwise.
  screen.getByRole("button", { name: before });
  expect(screen.queryByText(/^You have done more since/)).toBeNull();
});

it("a map no campaign sees is marked on the map around it, and not faded", async () => {
  const oskmark = () => drawn.tree!.byId.get("oskmark")!.map;
  const whole = oskmark().layers[0].opacity;
  await find("Oskmark");
  const who = (c: string) => screen.findByLabelText(`${c}: who sees it`);
  fireEvent.change(await who("Lantern Road"), { target: { value: "dm" } });
  await find("Quessaly");
  await panel("Quessaly");
  // Sandbox still sees it.
  expect(oskmark().name).toBe("Oskmark");
  await find("Oskmark");
  fireEvent.change(await who("Sandbox"), { target: { value: "dm" } });
  await waitFor(() => expect(where().textContent).toContain("Hidden from players"));
  expect(oskmark().name).toBe("Oskmark");
  await find("Quessaly");
  await waitFor(() => expect(oskmark().name).toBe("Oskmark (hidden)"));
  expect(oskmark().layers[0].opacity).toBe(whole);
});

it("Ctrl+Z on a tick box or a colour just changed undoes that", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Settings of Quessaly" }));
  await panel("World: Quessaly");
  const page = () => screen.getByLabelText<HTMLInputElement>("A page with every credit");
  page().focus();
  fireEvent.click(page());
  expect(page().checked).toBe(false);
  fireEvent.keyDown(page(), { key: "z", ctrlKey: true });
  await waitFor(() => expect(page().checked).toBe(true));

  const crest = () => screen.getByLabelText<HTMLInputElement>("Colour of the wave tops");
  const before = crest().value;
  fireEvent.change(crest(), { target: { value: "#123456" } });
  crest().focus();
  expect(crest().value).toBe("#123456");
  fireEvent.keyDown(crest(), { key: "z", ctrlKey: true });
  await waitFor(() => expect(crest().value).toBe(before));
});

it("a sound that was added can be deleted, and brought back", async () => {
  const { toast } = await import("sonner");
  const { Toaster } = await import("@/components/ui/sonner");
  render(<Toaster />);
  toast.dismiss();
  await find("Quessaly");
  fireEvent.click(task("Sound"));
  await screen.findByRole("option", { name: "frog-chorus.ogg" });
  fireEvent.change(screen.getByLabelText("Sound file"), {
    target: { value: "audio/frog-chorus.ogg" },
  });
  fireEvent.change(screen.getByLabelText("Where it plays"), { target: { value: "saltmeadow" } });
  fireEvent.click(screen.getByRole("button", { name: "Add sound" }));
  await panel("Saltmeadow");
  fireEvent.click(screen.getByRole("button", { name: "Delete sound" }));
  await screen.findByText("The sound is deleted.");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await screen.findByText("Undone: Delete sound");
  screen.getByRole("button", { name: "Undo: Add sound" });
});

describe("the view Fog was opened with (R-130)", () => {
  const show = () => screen.getByLabelText<HTMLSelectElement>("Show what a campaign can see");
  const fogOf = (id: string) =>
    fireEvent.change(screen.getByLabelText("Campaign"), { target: { value: id } });
  beforeEach(async () => {
    await find("Quessaly");
    fireEvent.click(task("Fog"));
    await panel("Fog");
  });

  it("comes back when Fog closes", () => {
    fogOf("sandbox");
    fogOf("main");
    expect(show().value).toBe("main");
    fireEvent.click(within(details()).getByRole("button", { name: "Close" }));
    expect(show().value).toBe("");
  });

  it("stays as the DM set it at the top meanwhile", () => {
    fogOf("sandbox");
    fireEvent.change(show(), { target: { value: "main" } });
    fireEvent.click(task("Fog"));
    expect(show().value).toBe("main");
  });
});

it("Enter on a map in the tree puts the tree away and goes to where the map sits (R-131)", async () => {
  fireEvent.click(task("Map tree"));
  const row = await screen.findByRole("button", { name: "Oskmark" });
  // A click with the mouse leaves the tree open.
  fireEvent.click(row, { detail: 1 });
  expect(row).toBeInTheDocument();
  row.focus();
  fireEvent.click(row, { detail: 0 });
  await waitFor(() => expect(screen.getByLabelText("Where it sits")).toHaveFocus());
  expect(row).not.toBeInTheDocument();
});

it("on a narrow window the panel can be put away, and comes back with what is picked (R-130)", async () => {
  cleanup();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("699"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  render(<EditorPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Go on anyway" }));
  const shut = () => details().classList.contains("hidden");
  fireEvent.click(await screen.findByRole("button", { name: "Show the map" }));
  expect(shut()).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Show the panel" }));
  expect(shut()).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Show the map" }));
  fireEvent.click(task("Map tree"));
  expect(shut()).toBe(false);
});

it("on a narrow window, a note chosen while another is open shows the panel again (R-130)", async () => {
  cleanup();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("699"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  render(<EditorPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Go on anyway" }));
  await find("wexley-tarn");
  await panel("wexley-tarn");
  fireEvent.click(await screen.findByRole("button", { name: "Show the map" }));
  expect(details().classList.contains("hidden")).toBe(true);
  await find("odd-fennick");
  await panel("odd-fennick");
  expect(details().classList.contains("hidden")).toBe(false);
});
