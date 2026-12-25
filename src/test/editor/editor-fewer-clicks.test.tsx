/** R-93, on the editor's page: showing several, a remembered campaign, secrets in Find, pins in a row. */
import { Children, isValidElement, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EditorPage from "@/editor/EditorPage";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { editorServer } from "../helpers/editorServer";

/** What the canvas was last given to draw. */
const drawn = vi.hoisted((): { children?: ReactNode } => ({}));
vi.mock("@/atlas/canvas/AtlasCanvas", () => ({
  AtlasCanvas: ({ children }: { children: ReactNode }) => {
    drawn.children = children;
    return null;
  },
}));

let server: ReturnType<typeof editorServer>;
const note = (id: string, title: string, atlas = "", body = "Text.") =>
  server.put(
    `quessaly/npcs/${id}.md`,
    `---\ntitle: ${title}\natlas:\n  type: npc\n  visibility: dm\n${atlas}---\n\n${body}\n`,
  );
const open = async () => {
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
};
beforeEach(() => {
  server = editorServer();
  const { api } = server;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const at = new URL(url, "http://localhost");
    if (at.pathname === P.source) return Response.json(await api.source());
    if (at.pathname === P.notes) return Response.json({ notes: await api.notes() });
    if (at.pathname === P.note) return Response.json(await api.note(at.searchParams.get("path")!));
    if (at.pathname === P.write)
      return Response.json({ files: await api.write(JSON.parse(String(init!.body)).files) });
    return Response.json({ images: [], audio: [], unusableAudio: [], text: "" });
  });
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  await server.close();
});

const find = async (name: string) => {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", { name: /^Find a map/ });
  fireEvent.change(box, { target: { value: name } });
  await act(async () => {
    fireEvent.keyDown(box, { key: "Enter" });
  });
};
const panel = (name: string | RegExp) => screen.findByRole("region", { name });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** Click the map, where a tool waits for that. */
const clickMap = async (x: number, y: number) => {
  const layer = Children.toArray(drawn.children).find(
    (el) => isValidElement<{ onPick?: unknown }>(el) && el.props.onPick,
  ) as { props: { onPick: (p: [number, number]) => void } };
  await act(async () => layer.props.onPick([x, y]));
};

/** Draw these points, with the tool that waits for them. */
const draw = async (points: [number, number][]) => {
  const layer = Children.toArray(drawn.children).find(
    (el) => isValidElement<{ onPoints?: unknown }>(el) && el.props.onPoints,
  ) as { props: { onPoints: (p: [number, number][]) => void } };
  await act(async () => layer.props.onPoints(points));
};

it("shows ticked people to one campaign, after saying what that shows, as one undo step", async () => {
  note("ada", "Ada Quill", "", "Seen. %%The thief.%%");
  note("bo", "Bo Tansy");
  await open();
  await find("Oskmark");
  for (const name of ["Ada Quill", "Bo Tansy"]) {
    press("Place pin");
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));
    await clickMap(30, 100);
    press("Place pin");
  }
  press("On this map");
  await panel("On Oskmark");
  fireEvent.click(screen.getByRole("checkbox", { name: /Ada Quill/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Bo Tansy/ }));
  press("Show to Lantern Road…");
  const dialog = await screen.findByRole("alertdialog", { name: "Show to Lantern Road?" });
  await within(dialog).findByText("Players will see (2)");
  within(dialog).getByText(/players of Lantern Road get this the next time you publish/);
  within(dialog).getByText(/Nothing changes for Sandbox/);
  within(dialog).getByText(/The DM only parts of the text stay hidden/);
  // Reading it changes nothing.
  screen.getByRole("button", { name: "Undo: Place pin", hidden: true });
  fireEvent.click(within(dialog).getByRole("button", { name: "Show 2 to Lantern Road" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  // Seen now by one of the two campaigns, so they can still be ticked for the other.
  press("Undo: Show 2 to Lantern Road");
  await waitFor(() => screen.getByRole("button", { name: "Undo: Place pin" }));
  press("Redo: Show 2 to Lantern Road");
  await waitFor(() => screen.getByRole("button", { name: "Undo: Show 2 to Lantern Road" }));
});

const showDialog = async (campaign: string) => {
  press(`Show to ${campaign}…`);
  const dialog = await screen.findByRole("alertdialog", { name: `Show to ${campaign}?` });
  await within(dialog).findByText(/^Players will see/);
  return dialog;
};

it("unticks what was shown, also a pin that only its note held back", async () => {
  // Its pin is for players already, so showing it changes the note and not the pin.
  note("marra-quillon", "Marra Quillon");
  await open();
  await find("Oskmark");
  press("On this map");
  await panel("On Oskmark");
  const marra = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /Marra Quillon/ });
  fireEvent.click(marra());
  const dialog = await showDialog("Lantern Road");
  fireEvent.click(within(dialog).getByRole("button", { name: "Show 1 to Lantern Road" }));
  await screen.findByRole("button", { name: "Undo: Show 1 to Lantern Road" });
  // She can still be ticked for Sandbox, but isn't.
  await waitFor(() => expect(marra().checked).toBe(false));
  expect(screen.queryByText("1 ticked")).toBeNull();
});

it("shows nothing when the atlas changed under the window, and keeps the ticks", async () => {
  note("ada", "Ada Quill");
  await open();
  await find("Oskmark");
  press("Place pin");
  fireEvent.click(await screen.findByRole("button", { name: /^Ada Quill/ }));
  await clickMap(30, 100);
  press("On this map");
  await panel("On Oskmark");
  fireEvent.click(screen.getByRole("checkbox", { name: /Marra Quillon/ }));
  const dialog = await showDialog("Lantern Road");
  const go = within(dialog).getByRole("button", { name: "Show 1 to Lantern Road" });
  const undo = screen.getByRole("button", { name: "Undo: Place pin", hidden: true });
  const refused = vi.spyOn(toast, "error");
  // Both before the page is drawn again: the plan is of the atlas before the undo.
  act(() => {
    undo.click();
    go.click();
  });
  expect(refused).toHaveBeenCalledWith(
    "The atlas changed just now, so nothing is shown. Try again.",
    expect.anything(),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(screen.queryByRole("button", { name: /^Undo: Show/ })).toBeNull();
  screen.getByText("1 ticked");
});

it("Ctrl+Z takes back the pin just placed, until something is typed in the search box", async () => {
  note("ada", "Ada Quill");
  await open();
  await find("Oskmark");
  press("Place pin");
  fireEvent.click(await screen.findByRole("button", { name: /^Ada Quill/ }));
  await clickMap(30, 100);
  const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Find a note" });
  await screen.findByRole("button", { name: "Undo: Place pin" });
  expect(document.activeElement).toBe(box());
  fireEvent.keyDown(box(), { key: "z", ctrlKey: true });
  await screen.findByRole("button", { name: "Redo: Place pin" });
  expect(document.activeElement).toBe(box());
  fireEvent.keyDown(box(), { key: "y", ctrlKey: true });
  await screen.findByRole("button", { name: "Undo: Place pin" });
  // Typed text has an undo of its own, also when it was cleared again.
  for (const value of ["bo", ""]) {
    fireEvent.change(box(), { target: { value } });
    fireEvent.keyDown(box(), { key: "z", ctrlKey: true });
    screen.getByRole("button", { name: "Undo: Place pin" });
  }
});

it("remembers the chosen campaign, and forgets one that is gone", async () => {
  await open();
  const box = () => screen.getByLabelText<HTMLSelectElement>("Show what a campaign can see");
  expect(box().value).toBe("");
  fireEvent.change(box(), { target: { value: "sandbox" } });
  cleanup();
  await open();
  expect(box().value).toBe("sandbox");
  cleanup();
  localStorage.setItem("atlas-editor-campaign", "not-here");
  await open();
  expect(box().value).toBe("");
});

it("Find opens a note at the secret that was looked up", async () => {
  note(
    "ada",
    "Ada Quill",
    "  secrets:\n    - { id: s-1, password: oak, teaser: A sealed letter, reveal: She is the queen }\n    - { id: s-2, for: Nib, reveal: She knows you }\n",
    "Hello.\n\n{{secret:s-1}}\n\n{{secret:s-2}}",
  );
  await open();
  await find("sealed letter");
  await panel("Ada Quill");
  const first = await screen.findByRole("region", { name: "Secret behind a password" });
  await waitFor(() => expect(document.activeElement).toBe(first));
  await find("secret nib");
  const second = await screen.findByRole("region", { name: "Secret for Nib" });
  await waitFor(() => expect(document.activeElement).toBe(second));
});

it("Find opens a note on no map to read, and can place it instead", async () => {
  note("ada", "Ada Quill");
  await open();
  await find("Oskmark");
  await find("Ada Quill");
  await panel("Ada Quill");
  await find("Place Ada Quill");
  await screen.findByText("Click Oskmark where Ada Quill is.");
});

it("a route on a map without a width gets one while it is drawn", async () => {
  const file = "skerrow/_atlas/world.yaml";
  server.put(file, server.read(file).replace("unitsPerPixel: 2, unitLabel: mi", "unitsPerPixel: 1, unitLabel: px")); // prettier-ignore
  await open();
  await find("Skerrow Isles");
  press("Draw route");
  await draw([
    [10, 10],
    [90, 10],
  ]);
  await screen.findByText("No distance yet.");
  expect(screen.queryByLabelText(/^Speed/)).toBeNull();
  const width = screen.getByLabelText("Width of the map");
  fireEvent.change(width, { target: { value: "500" } });
  fireEvent.keyDown(width, { key: "Enter" });
  const speed = await screen.findByLabelText<HTMLInputElement>("Speed (mi an hour)");
  expect(speed.value).toBe("3");
  expect(screen.queryByText("No distance yet.")).toBeNull();
  // Leaving the field with the mouse on Finish route must not move that button away.
  expect(screen.getByLabelText("Width of the map")).toBe(width);
  fireEvent.change(screen.getByLabelText("Unit"), { target: { value: "km" } });
  expect((await screen.findByLabelText<HTMLInputElement>("Speed (km an hour)")).value).toBe("5");
});

it("the unit picked before the width is the one the width is saved in", async () => {
  const file = "skerrow/_atlas/world.yaml";
  server.put(file, server.read(file).replace("unitsPerPixel: 2, unitLabel: mi", "unitsPerPixel: 1, unitLabel: px")); // prettier-ignore
  await open();
  await find("Skerrow Isles");
  press("Draw route");
  await screen.findByText("No distance yet.");
  const unit = screen.getByLabelText<HTMLSelectElement>("Unit");
  fireEvent.change(unit, { target: { value: "km" } });
  expect(unit.value).toBe("km");
  const width = screen.getByLabelText("Width of the map");
  fireEvent.change(width, { target: { value: "100" } });
  fireEvent.blur(width);
  const speed = await screen.findByLabelText<HTMLInputElement>("Speed (km an hour)");
  expect(speed.value).toBe("5");
});

it("Place pin is ready for the next one, and a new note has the kind of the last", async () => {
  await open();
  await find("Oskmark");
  press("Place pin");
  const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Find a note" });
  expect(document.activeElement).toBe(box());
  for (const [title, first] of [
    ["Ada Quill", "place"],
    ["Bo Tansy", "npc"],
  ]) {
    fireEvent.change(box(), { target: { value: title } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await panel("New note");
    const kind = screen.getByLabelText<HTMLSelectElement>("What is it about?");
    expect(kind.value).toBe(first);
    fireEvent.change(kind, { target: { value: "npc" } });
    press("Write it, then place it");
    await screen.findByText(`Click Oskmark where ${title} is.`);
    await clickMap(30, 100);
    await screen.findByText(`${title} is on Oskmark. Pick the next note, or close this.`);
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe("");
  }
  press("Settings of this pin");
  await panel("Bo Tansy");
  screen.getByRole("button", { name: "Delete pin" });
});

it("a deep map's trail folds in the middle, and still leads to each map", async () => {
  await open();
  await find("Mirefold Cellars");
  fireEvent.keyDown(screen.getByRole("button", { name: "The maps in between" }), { key: "Enter" });
  const maps = (await screen.findAllByRole("menuitem")).map((m) => m.textContent);
  expect(maps).toEqual(["Quessaly", "Oskmark", expect.stringContaining("Mirefold")]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Oskmark" }));
  await panel("Oskmark");
  expect(screen.queryByRole("button", { name: "The maps in between" })).toBeNull();
});

it("a new note is ready to be typed in, and Ctrl+Z there still takes the note back", async () => {
  await open();
  press("Write note");
  fireEvent.click(await screen.findByRole("button", { name: "New note" }));
  await panel("New note");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Old Brannoch" } });
  const write = screen.getByRole("button", { name: /^Write it/ });
  write.focus();
  fireEvent.click(write);
  await panel("Old Brannoch");
  const text = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Text" });
  await waitFor(() => expect(document.activeElement).toBe(text()));
  // Nothing typed yet: the key is for the atlas, not for the empty box.
  await act(async () => {
    fireEvent.keyDown(text(), { key: "z", ctrlKey: true });
  });
  await waitFor(() => screen.getByRole("button", { name: "Redo: Write note" }));
});

it("Ctrl+Z in a note's text that was typed in is for that text", async () => {
  await open();
  press("Write note");
  fireEvent.click(await screen.findByRole("button", { name: "New note" }));
  await panel("New note");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Old Brannoch" } });
  press(/^Write it/);
  await panel("Old Brannoch");
  const text = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Text" });
  fireEvent.change(text, { target: { value: "Toll" } });
  fireEvent.change(text, { target: { value: "" } });
  await act(async () => {
    fireEvent.keyDown(text, { key: "z", ctrlKey: true });
  });
  await panel("Old Brannoch");
});

it("asks for the name of a finished area or route in its field", async () => {
  await open();
  await find("Oskmark");
  for (const [task, finish] of [
    ["Hide area", "Finish area"],
    ["Draw route", "Finish route"],
  ]) {
    press(task);
    await panel(task);
    await draw([
      [10, 10],
      [60, 10],
      [60, 60],
    ]);
    press(finish);
    const name = screen.getByLabelText("Name");
    expect(document.activeElement).toBe(name);
    fireEvent.change(name, { target: { value: `The ${task}` } });
    await act(async () => {
      fireEvent.keyDown(name, { key: "Enter" });
    });
    await panel(`The ${task}`);
  }
});

it("shows one hidden pin with its note from its own settings, to the chosen campaign only", async () => {
  note("ada", "Ada Quill");
  await open();
  await find("Oskmark");
  press("Place pin");
  fireEvent.click(await screen.findByRole("button", { name: /^Ada Quill/ }));
  await clickMap(30, 100);
  press("Settings of this pin");
  await panel("Ada Quill");
  screen.getByRole("button", { name: "Show to Sandbox…" });
  fireEvent.change(screen.getByLabelText("Show what a campaign can see"), {
    target: { value: "main" },
  });
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Show to Sandbox…" })).toBeNull(),
  );
  const dialog = await showDialog("Lantern Road");
  within(dialog).getByText(/Nothing changes for Sandbox/);
  fireEvent.click(within(dialog).getByRole("button", { name: "Show 1 to Lantern Road" }));
  await screen.findByRole("button", { name: "Undo: Show 1 to Lantern Road" });
  // They have it now, so there is nothing left to show them.
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Show to Lantern Road…" })).toBeNull(),
  );
});

it("the fog panel says at once when a map under fog stops publishing by its name", async () => {
  await open();
  fireEvent.change(screen.getByLabelText("Show what a campaign can see"), {
    target: { value: "sandbox" },
  });
  await find("Quessaly");
  press("Fog");
  await panel("Fog");
  expect(screen.queryByText(/Publishing stops/)).toBeNull();
  // Oskmark is a map on this one, and a note these players have.
  press("Put fog on it");
  await screen.findByText(/called "Oskmark"/);
  press("Undo: Change whether it is found");
  await waitFor(() => expect(screen.queryByText(/Publishing stops/)).toBeNull());
});
