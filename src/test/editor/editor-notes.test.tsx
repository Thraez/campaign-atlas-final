/**
 * The note editor (R-63) in the real editor page, store and dev-server routes;
 * only the canvas is left out.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkSourceTexts } from "@/atlas/content/v2SourceSet";
import { Toaster } from "@/components/ui/sonner";
import { readNote } from "@/atlas/content/readNote";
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
const WORLD = "quessaly/_atlas/world.yaml";
let server: ReturnType<typeof editorServer>;

/** What a person does, on `fireEvent`: focus moves as it would. */
const user = {
  click: async (el: Element) => {
    fireEvent.mouseDown(el);
    fireEvent.click(el);
  },
  type: async (el: HTMLElement, text: string) => {
    act(() => el.focus());
    const field = el as HTMLInputElement;
    fireEvent.change(field, { target: { value: field.value + text } });
  },
  key: async (key: string) => {
    fireEvent.keyDown(document.activeElement!, { key });
  },
  leave: async () => act(() => (document.activeElement as HTMLElement).blur()),
  choose: async (el: HTMLElement, value: string) => {
    fireEvent.change(el, { target: { value } });
  },
};

beforeEach(() => {
  server = editorServer();
  current.api = server.api;
});
afterEach(async () => {
  cleanup();
  await server.close();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => user.click(button(name));
const saved = () =>
  waitFor(() => expect(screen.getByText("Saved")).toBeTruthy(), { timeout: 5000 });
const openPage = async () => {
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
};
async function openNote(title: string) {
  await click("Write note");
  await user.type(screen.getByLabelText("Find a note"), title);
  await click(new RegExp(`^${title}`));
  await screen.findByRole("region", { name: title });
}
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Text" });
const world = () => {
  const files = ["_atlas/atlas.yaml", "_atlas/campaigns/main.yaml", "_atlas/campaigns/sandbox.yaml", WORLD, "skerrow/_atlas/world.yaml"]; // prettier-ignore
  const r = checkSourceTexts(new Map(files.map((f) => [f, server.read(f)])));
  if (r.ok === false) throw new Error(r.issues[0].message);
  return r.set.worlds.get("quessaly")!;
};

describe("writing", () => {
  it("a note keeps its id, so its address, when it gets another title (R-107)", async () => {
    expect(server.read(HASKEL)).not.toMatch(/^\s+id:/m);
    await openPage();
    await openNote("Haskel Thimbleby");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "" } });
    await user.type(screen.getByLabelText("Title"), "Old Haskel");
    await user.leave();
    await saved();
    expect(readNote(server.read(HASKEL), HASKEL)).toMatchObject({
      title: "Old Haskel",
      id: "haskel-thimbleby",
      idFromFrontmatter: true,
    });
  });

  it("a new note starts hidden, says the world is public, and is saved as typed", async () => {
    await openPage();
    await click("Write note");
    await click("New note");
    expect(screen.getByText(/anyone can read them, DM only notes too/)).toBeTruthy();
    await user.type(screen.getByLabelText("Title"), "Mira Voss");
    await click("Write it");
    await screen.findByRole("region", { name: "Mira Voss" });
    expect(screen.getByText(/anyone can read them, DM only notes too/)).toBeTruthy();
    await user.type(box(), "She sells maps.");
    await user.leave();
    await saved();
    const text = server.read("quessaly/npcs/mira-voss.md");
    expect(text).toContain("visibility: dm");
    expect(text).toMatch(/\nShe sells maps\.\n$/);
    // One step for the text, one for the note.
    await click("Undo: Edit note");
    expect(box().value).toBe("");
    await click("Undo: Write note");
    await waitFor(() => expect(screen.queryByRole("region", { name: "Mira Voss" })).toBeNull());
  });

  it("says that a [!dm] callout hides nothing", async () => {
    await openPage();
    await openNote("Haskel Thimbleby");
    expect(screen.queryByText(/hides nothing/)).toBeNull();
    await user.type(box(), "\n> [!dm] Only for the DM\n> He is the spy.\n");
    expect(screen.getByText(/^This note says "\[!dm\]", but that hides nothing/)).toBeTruthy();
    await user.leave();
    await saved();
  });

  it("puts a note on the timeline, and refuses a date the calendar doesn't have (R-87)", async () => {
    await openPage();
    render(<Toaster />);
    await openNote("Haskel Thimbleby");
    const date = screen.getByLabelText<HTMLInputElement>("When it happened");
    await user.choose(date, "212-09-01");
    fireEvent.keyDown(date, { key: "Enter" });
    await screen.findByText("The calendar of this world has 4 months.");
    expect(server.read(HASKEL)).not.toContain("212-09-01");
    // JavaScript reads this as a day in our own calendar.
    await user.choose(date, "9 April 212");
    expect(screen.getByText("Not saved yet")).toBeTruthy();
    fireEvent.keyDown(date, { key: "Enter" });
    expect(server.read(HASKEL)).not.toMatch(/date:/);
    await user.choose(date, "212-02-07");
    fireEvent.keyDown(date, { key: "Enter" });
    await screen.findByText(/^On the timeline: .*Thaw.*212/);
    await saved();
    expect(server.read(HASKEL)).toMatch(/date: "?212-02-07/);
  });

  it("keeps what was typed when the panel is closed at once", async () => {
    await openPage();
    await openNote("Haskel Thimbleby");
    fireEvent.change(box(), { target: { value: "Half a thou" } });
    fireEvent.click(button("Close"));
    await saved();
    expect(server.read(HASKEL)).toMatch(/\nHalf a thou\n$/);
    expect(button("Undo: Edit note")).toBeTruthy();
  });

  it("offers notes after [[, and makes one that isn't there with its link", async () => {
    await openPage();
    await openNote("Haskel Thimbleby");
    fireEvent.change(box(), { target: { value: "" } });
    await user.type(box(), "See [[oskm");
    expect(
      within(screen.getByRole("listbox")).getByRole("option", { name: /Oskmark/ }),
    ).toBeTruthy();
    await user.key("Enter");
    expect(box().value).toBe("See [[Oskmark]]");
    await user.type(box(), " and [[Tin Bridge");
    await user.key("Enter");
    expect(box().value).toBe("See [[Oskmark]] and [[Tin Bridge]]");
    await user.leave();
    await saved();
    expect(server.has("quessaly/lore/tin-bridge.md")).toBe(true);
    // Players get this note and not the new one.
    expect(screen.getByText(/They see "…" in place of the link\./)).toBeTruthy();
    await click("Open Tin Bridge");
    const back = await screen.findByRole("region", { name: "Tin Bridge" });
    expect(within(back).getByRole("button", { name: "Haskel Thimbleby" })).toBeTruthy();
  });

  it("Esc closes the list, then leaves the box, and the panel stays", async () => {
    await openPage();
    await openNote("Haskel Thimbleby");
    fireEvent.change(box(), { target: { value: "" } });
    await user.type(box(), "[[osk");
    await user.key("Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(box());
    await user.key("Escape");
    expect(document.activeElement).not.toBe(box());
    expect(box().value).toBe("[[osk");
  });

  it("marks a part for the DM, and the players' preview leaves it out", async () => {
    await openPage();
    await openNote("Haskel Thimbleby");
    fireEvent.change(box(), { target: { value: "Seen. Secret" } });
    box().setSelectionRange(6, 12);
    fireEvent.select(box());
    await click("DM only");
    expect(box().value).toBe("Seen. %%Secret%%");
    await click("Preview");
    const preview = () => screen.getByTestId("note-preview").textContent;
    expect(preview()).toContain("Secret");
    await user.choose(screen.getByLabelText("Read it as"), "main");
    expect(preview()).toContain("Seen.");
    expect(preview()).not.toContain("Secret");
  });

  it("the players' preview leaves out the name of a note they don't get", async () => {
    await openPage();
    await openNote("Haskel Thimbleby");
    fireEvent.change(box(), { target: { value: "Under [[The Ninth Lantern]] he waits." } });
    await click("Preview");
    const preview = () => screen.getByTestId("note-preview").textContent;
    expect(preview()).toContain("The Ninth Lantern");
    await user.choose(screen.getByLabelText("Read it as"), "main");
    expect(preview()).toContain("he waits");
    expect(preview()).not.toContain("Lantern");
  });
});

describe("who sees it", () => {
  it("the note's own setting and each campaign's", async () => {
    await openPage();
    await openNote("Haskel Thimbleby");
    const own = () => screen.getByLabelText<HTMLSelectElement>("The note itself");
    const main = () =>
      screen.queryByLabelText<HTMLSelectElement>(/^Lantern Road: who sees the note/);
    await user.choose(own(), "dm");
    expect(main()).toBeNull();
    expect(screen.getByText(/Set it to Players, then choose here/)).toBeTruthy();
    await user.choose(own(), "player");
    await user.choose(main()!, "dm");
    expect(main()!.value).toBe("dm");
    await saved();
    expect(world().notes!["haskel-thimbleby"]).toMatchObject({
      basedOn: "player",
      visibility: { main: "dm" },
    });
  });

  it("explains an entry made for another value and offers to use it again", async () => {
    const own = /visibility: \w+/.exec(server.read(HASKEL))![0];
    expect(own).toBe("visibility: player");
    server.put(HASKEL, server.read(HASKEL).replace(own, "visibility: rumor"));
    await openPage();
    await openNote("Haskel Thimbleby");
    expect(screen.getByText(/set to Players, as a rumour now/)).toBeTruthy();
    await click("Use these choices again");
    expect(screen.queryByText(/set to Players, as a rumour now/)).toBeNull();
    await saved();
    expect(world().notes!["haskel-thimbleby"].basedOn).toBe("rumor");
  });
});

describe("a note from the vault", () => {
  it("can't be rewritten or deleted, but its picture and maps can be set", async () => {
    server.put(HASKEL, server.read(HASKEL).replace("atlas:\n", "atlas:\n  source: vault\n"));
    const before = server.read(HASKEL);
    await openPage();
    await openNote("Haskel Thimbleby");
    expect(screen.getByText(/From your vault/)).toBeTruthy();
    expect(screen.queryByLabelText("Title")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete note" })).toBeNull();
    await click("Text");
    expect(box().readOnly).toBe(true);
    await click("Choose a picture");
    await user.click((await screen.findByRole("list", { name: "This world's pictures" })).querySelector("button")!); // prettier-ignore
    await user.click(screen.getByRole("checkbox", { name: "Tallowford" }));
    await saved();
    expect(world().notes!["haskel-thimbleby"]).toMatchObject({
      picture: expect.stringMatching(/^images\//),
      belongsTo: expect.arrayContaining(["tallowford"]),
    });
    expect(server.read(HASKEL)).toBe(before);
  });
});

describe("a monument", () => {
  it("asks for a picture, says where it shows, and takes one", async () => {
    await openPage();
    await openNote("The Lantern Arch");
    expect(screen.getByText("Shown in the story of")).toBeTruthy();
    expect(screen.queryByText(/This monument has no picture/)).toBeNull();
    await click("Take it away");
    expect(screen.getByText(/This monument has no picture/)).toBeTruthy();
    await click("Choose a picture");
    fireEvent.change(screen.getByLabelText("Picture file"), {
      target: { files: [new File(["x"], "arch-2.png", { type: "image/png" })] },
    });
    expect(await screen.findByRole("img", { name: "Picture of The Lantern Arch" })).toBeTruthy();
  });
});

describe("deleting", () => {
  it("lists what goes with it, moves it to the archive, and can be undone", async () => {
    const text = server.read("quessaly/places/saltmeadow.md");
    await openPage();
    await openNote("Saltmeadow");
    await click("Delete note");
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toMatch(/These notes link to it: .*The Lantern Arch/);
    await user.click(within(ask).getByRole("button", { name: "Delete note" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Saltmeadow" })).toBeNull());
    await saved();
    expect(server.read("quessaly/archive/saltmeadow.md")).toBe(text);
    await click("Undo: Delete note");
    await waitFor(() => expect(server.has("quessaly/places/saltmeadow.md")).toBe(true));
  });
});

it("a reload opens the note that was open", async () => {
  await openPage();
  await openNote("Haskel Thimbleby");
  cleanup();
  await openPage();
  await screen.findByRole("region", { name: "Haskel Thimbleby" });
});

describe("a note changed on disk while it is open", () => {
  it("shows the new text, or says so when it was edited here", async () => {
    await openPage();
    await openNote("Haskel Thimbleby");
    server.put(HASKEL, server.read(HASKEL) + "\nFrom Obsidian.\n");
    fireEvent.focus(window);
    await waitFor(() => expect(box().value).toContain("From Obsidian."));
    fireEvent.change(box(), { target: { value: "Mine." } });
    await saved();
    server.put(HASKEL, server.read(HASKEL) + "\nAgain.\n");
    fireEvent.focus(window);
    const said = await screen.findByText(/^Haskel Thimbleby changed in another window or program/);
    // On a line of its own: in the bar it pushed the buttons onto a second row (R-130).
    expect(said.closest("header")).toBeNull();
    expect(box().value).toBe("Mine.");
    await click("Reload");
    await waitFor(() => expect(box().value).toContain("Again."));
  });
});

describe("from a map", () => {
  it("the map tree starts a note, and Place pin gets the note it made", async () => {
    await openPage();
    await click("Map tree");
    await click("Oskmark");
    await click("Place pin");
    await click("New note");
    await user.type(screen.getByLabelText("Title"), "Old Well");
    await click("Write it, then place it");
    await screen.findByText("Click Oskmark where Old Well is.");
  });

  it("writes about an area, which is hidden until its note is shown", async () => {
    await openPage();
    await openNote("Saltmeadow");
    // The area it is attached to, from the note.
    await user.click(screen.getByRole("button", { name: /^The area .* on / }));
    await screen.findByText("Who sees it");
    expect(screen.getByText("Who sees the note")).toBeTruthy();
    await user.choose(screen.getByLabelText("Its note"), "");
    await click("Write about this place");
    await screen.findByLabelText("Title");
    expect(screen.getByRole("button", { name: /^The area .* on / })).toBeTruthy();
    await saved();
    await click("Undo: Write note");
    await screen.findByRole("button", { name: "Write about this place" });
  });
});
