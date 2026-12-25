/** The list of notes and "File as" (R-72). */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { noteEntry } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import type { EditorApi } from "@/editor/api";
import EditorPage from "@/editor/EditorPage";
import { NoteFinder } from "@/editor/panels/NoteFinder";
import { ALL_NOTES, listNotes, misfiledNotes, notesOnMaps } from "@/editor/model/noteList";
import { editorNote } from "@/test/helpers/editorNote";
import { editorServer } from "@/test/helpers/editorServer";
import { testSet } from "@/test/helpers/editorSet";

const current = vi.hoisted(() => ({ api: null as unknown }));
vi.mock("@/editor/api", async (original) => ({
  ...(await original<object>()),
  editorApi: new Proxy(
    {},
    { get: (_, key) => (current.api as Record<PropertyKey, unknown>)[key] },
  ) as EditorApi,
}));
vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

describe("the order and the filters", () => {
  const set = testSet();
  const notes = [
    editorNote({ id: "a", title: "Ash", type: "npc", dateValue: 5 }),
    editorNote({ id: "b", title: "Birch", type: "event", date: "212-04", tags: ["feast"] }),
    editorNote({ id: "c", title: "Cedar", type: "lore" }),
    editorNote({ id: "d", title: "Dogwood", type: "lore", world: "skerrow", date: "900" }),
    editorNote({ id: "e", title: "Elm", type: "event", date: "212-04-09" }),
  ];
  const titles = (f: Partial<typeof ALL_NOTES>, onMap = new Set<string>()) =>
    listNotes(set, notes, { ...ALL_NOTES, ...f }, onMap, (t) => t).map((n) => n.title);

  it("by name, or newest first in each world with undated notes last", () => {
    expect(titles({})).toEqual(["Ash", "Birch", "Cedar", "Dogwood", "Elm"]);
    expect(titles({ sort: "date" })).toEqual(["Elm", "Birch", "Ash", "Dogwood", "Cedar"]);
  });

  it("by kind, by tag, and without the notes on a map", () => {
    expect(titles({ kind: "events" })).toEqual(["Birch", "Elm"]);
    expect(titles({ query: "FEAST" })).toEqual(["Birch"]);
    expect(titles({ kind: "lore", unplaced: true }, new Set(["c"]))).toEqual(["Dogwood"]);
  });

  it("a note that belongs to an area counts as on a map", () => {
    const on = notesOnMaps(set, notes);
    expect(on.has("saltmeadow")).toBe(true);
    expect(on.has("c")).toBe(false);
  });

  it("so does the note that tells a map's story, in the map's own world only", () => {
    const town = editorNote({ id: "t", title: " oskmark " });
    const other = editorNote({ id: "u", title: "Oskmark", world: "skerrow" });
    const on = notesOnMaps(set, [town, other]);
    expect([on.has("t"), on.has("u")]).toEqual([true, false]);
  });
});

describe("an atlas with no notes", () => {
  it("says so, and not that nothing matches (R-96)", () => {
    render(<NoteFinder notes={[]} onPick={() => {}} onNew={() => {}} />);
    expect(screen.getByText("No notes yet.")).toBeInTheDocument();
    expect(screen.queryByText("No note matches.")).toBeNull();
    cleanup();
  });
});

describe("notes filed wrong", () => {
  const why = (type: string, path: string, tags: string[] = []) =>
    misfiledNotes([editorNote({ id: "x", type, path, tags })]).map((m) => [m.type, m.why]);

  it("goes by a tag first, then by the folder", () => {
    expect(why("note", "w/npcs/x.md")).toEqual([["npc", { folder: "npcs" }]]);
    expect(why("note", "w/places/north/x.md")).toEqual([["place", { folder: "places" }]]);
    expect(why("note", "w/npcs/x.md", ["item"])).toEqual([["item", { tag: "item" }]]);
  });

  it("leaves a type the DM chose, and a folder that says nothing", () => {
    expect(why("event", "w/npcs/x.md", ["item"])).toEqual([]);
    expect(why("tavern", "w/npcs/x.md")).toEqual([]);
    expect(why("note", "w/lore/x.md")).toEqual([]);
    expect(why("note", "w/x.md")).toEqual([]);
  });

  it("reads tags and dates as the build does", () => {
    const entry = (yaml: string) =>
      noteEntry(readNote(`---\n${yaml}---\n`, "w/f/x.md"), "w/f/x.md", false);
    expect(entry('tags: [npc]\natlas:\n  date: "212-04"\n  dateValue: 3\n')).toMatchObject({
      tags: ["npc"],
      date: "212-04",
      dateValue: 3,
    });
    expect(entry("atlas:\n  tags: npc\n  date: 1200-01-02\n")).toMatchObject({
      tags: ["npc"],
      date: "1200-01-02",
    });
    expect(entry("atlas:\n  date: 187\n").date).toBeUndefined();
  });
});

describe("in the editor", () => {
  let server: ReturnType<typeof editorServer>;
  beforeEach(() => {
    server = editorServer();
    current.api = server.api;
  });
  afterEach(async () => {
    cleanup();
    await server.close();
  });
  const open = async () => {
    render(<EditorPage />);
    await screen.findByRole("navigation", { name: "Tasks" });
    fireEvent.click(screen.getByRole("button", { name: "Write note" }));
  };
  const rows = () =>
    within(screen.getByRole("list", { name: "Notes" }))
      .queryAllByRole("button")
      .map((b) => b.textContent ?? "");
  const STRAY = "quessaly/npcs/tam-rell.md";
  const put = (extra = "") =>
    server.put(STRAY, `---\ntitle: Tam Rell\natlas:\n  id: tam-rell\n${extra}---\n\nA ferryman.\n`);

  it("says what is placed and what no players see, and keeps the filter", async () => {
    put();
    await open();
    const row = (title: string) => rows().find((r) => r.startsWith(title));
    expect(row("Saltmeadow")).toContain("On a map");
    expect(row("Tam Rell")).toMatch(/Not placed.*No players see it/);
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "lore" } });
    fireEvent.click(screen.getByLabelText("Only notes on no map"));
    const shown = rows();
    expect(shown.some((r) => r.startsWith("Tam Rell"))).toBe(true);
    expect(shown.some((r) => r.startsWith("Saltmeadow"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /^Tam Rell/ }));
    await screen.findByRole("region", { name: "Tam Rell" });
    fireEvent.click(screen.getByRole("button", { name: "Write note" }));
    expect(rows()).toEqual(shown);
  });

  it("files a note in one step that can be undone, with nothing else changed", async () => {
    put();
    const before = server.read(STRAY);
    await open();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "File as Person: Tam Rell" }));
    });
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Notes without a kind" })).toBeNull(),
    );
    await waitFor(() => expect(server.read(STRAY)).toContain("type: npc"), { timeout: 5000 });
    expect(server.read(STRAY).replace("  type: npc\n", "")).toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "Undo: File Tam Rell as Person" }));
    await screen.findByRole("button", { name: "File as Person: Tam Rell" });
    await waitFor(() => expect(server.read(STRAY)).toBe(before), { timeout: 5000 });
  });

  it("sends the DM to Obsidian for a note from the vault", async () => {
    put("  source: vault\n");
    await open();
    expect(screen.getByText(/write "type: npc" in its properties in Obsidian/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^File as/ })).toBeNull();
  });
});
