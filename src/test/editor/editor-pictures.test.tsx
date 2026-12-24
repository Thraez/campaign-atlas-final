/** A world's pictures: what uses them, credits for all at once, and deleting one. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { noteEntry } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "@/editor/api";
import type { Command } from "@/editor/model/commands";
import { setNotePicture } from "@/editor/model/noteCommands";
import { withNoteBody } from "@/editor/model/noteText";
import { pictureUses, showAllCredits, type PictureUse } from "@/editor/model/pictures";
import { setAssetCredit, setCredits } from "@/editor/model/world";
import { PicturesPanel } from "@/editor/panels/PicturesPanel";
import { EditorStore } from "@/editor/store";
import { editorNote } from "../helpers/editorNote";
import { editorServer } from "../helpers/editorServer";
import { runCommand, testSet } from "../helpers/editorSet";

const Q = "quessaly";
const world = (s: SourceSet) => s.worlds.get(Q)!;
const credit = (src: string, text: string) => setAssetCredit(Q, src, { credit: text });

describe("what uses a picture", () => {
  it("finds maps, notes and pictures set in the world's file, in any letter case", () => {
    const mira = editorNote({ id: "mira", title: "Mira", pictures: ["images/Raven.png"] });
    const other = editorNote({ id: "o", world: "skerrow", pictures: ["images/raven.png"] });
    const fen = editorNote({ id: "fen", title: "Fen" });
    const set = runCommand(testSet(), setNotePicture(fen, "images/raven.png"));
    const uses = pictureUses(world(set), [mira, other, fen]);
    expect(uses("images/raven.png").map((u) => u.name)).toEqual(["Mira", "Fen"]);
    expect(uses("images/oskmark.png")).toMatchObject([{ kind: "map", name: "Oskmark" }]);
    expect(uses("images/none.png")).toEqual([]);
    // The note is gone and its settings are not: still a use.
    expect(pictureUses(world(set), [])("images/raven.png")).toMatchObject([{ id: "fen" }]);
  });

  it("counts one named only in the hidden text of a secret, and says so", () => {
    const raw = (reveal: string) =>
      `---\ntitle: Mira\natlas:\n  images: [images/own.png]\n  secrets:\n    - id: s\n      for: Ada\n      reveal: ${JSON.stringify(reveal)}\n---\n`;
    const entry = (reveal: string) =>
      noteEntry(readNote(raw(reveal), "quessaly/npcs/mira.md"), "quessaly/npcs/mira.md", false);
    const uses = (reveal: string) => pictureUses(world(testSet()), [entry(reveal)]);
    const hidden = "See ![[Raven.png|300]] and ![x](images/old%20map.png)";
    expect(uses(hidden)("images/raven.png")).toMatchObject([{ name: "Mira", inSecret: true }]);
    expect(uses(hidden)("images/old map.png")).toHaveLength(1);
    // It never counts as a picture the note shows, or it could become the one players see.
    expect(entry(hidden).pictures).toEqual(["images/own.png"]);
    expect(uses("![[own.png]]")("images/own.png")).toEqual([
      { kind: "note", id: "mira", name: "Mira", path: "quessaly/npcs/mira.md" },
    ]);
  });

  it("credits for all: one change, the texts kept", () => {
    let set = runCommand(testSet(), credit("images/a.png", "Nib"));
    set = runCommand(set, credit("images/b.png", "Tam"));
    const off = runCommand(set, showAllCredits(Q, false));
    expect(Object.values(world(off).assetCredits!).every((c) => !c.enabled)).toBe(true);
    expect(world(off).assetCredits!["images/a.png"].credit).toBe("Nib");
    expect(showAllCredits(Q, false)(off)).toBe(off);
  });
});

describe("the list", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        images: ["images/oskmark.png", "images/raven.webp", "images/spare.png"],
        sizes: { "images/oskmark.png": 9e6, "images/raven.webp": 9e6, "images/spare.png": 2048 },
        audio: [],
        unusableAudio: [],
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const NOTES: EditorNote[] = [
    editorNote({ id: "mira", title: "Mira Voss", pictures: ["images/raven.webp"] }),
  ];
  const deleted = vi.fn(async () => null);
  const opened = vi.fn<(u: PictureUse) => void>();
  const labels: string[] = [];
  function Harness({ start, notes = NOTES }: { start: SourceSet; notes?: EditorNote[] }) {
    const [set, setSet] = useState(start);
    return (
      <>
        <PicturesPanel
          world={world(set)}
          notes={notes}
          version={0}
          run={(label: string, c: Command) => {
            labels.push(label);
            setSet(runCommand(set, c));
            return true;
          }}
          onDelete={deleted}
          onOpen={opened}
          onClose={() => {}}
        />
        <pre data-testid="world">{JSON.stringify(world(set))}</pre>
      </>
    );
  }
  const now = () => JSON.parse(screen.getByTestId("world").textContent!);
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const row = async (name: string) => (await screen.findByText(name)).closest("li")!;
  beforeEach(() => {
    deleted.mockClear();
    opened.mockClear();
    labels.length = 0;
  });

  it("shows a small preview, the size, a warning and what uses it", async () => {
    render(<Harness start={testSet()} />);
    const raven = await row("raven.webp");
    expect(raven.textContent).toContain("8.58 MB, too large");
    expect(raven.textContent).toContain("smaller copy");
    expect(raven.querySelector("img")!.getAttribute("src")).toContain("&small=1");
    fireEvent.click(within(raven).getByRole("button", { name: "Mira Voss" }));
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ path: NOTES[0].path }));
    const map = (await row("oskmark.png")).textContent;
    expect(map).toContain("8.58 MB, large");
    expect(map).toContain("Maps are kept at full quality");
    expect((await row("spare.png")).textContent).toContain("Not used");
  });

  it("holds a picture to the limits it is published under", async () => {
    let bytes = 3e6;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        images: ["images/oskmark.png"],
        sizes: { "images/oskmark.png": bytes },
        audio: [],
        unusableAudio: [],
      }),
    );
    const said = async (notes: EditorNote[]) => {
      render(<Harness start={testSet()} notes={notes} />);
      const text = (await row("oskmark.png")).textContent;
      cleanup();
      return text;
    };
    expect(await said([])).not.toContain("large");
    bytes = 27e6;
    expect(await said([])).toContain("A map can be 25 MB at most");
    // A note that shows the map's picture ships its own copy, under the limit for notes.
    bytes = 9e6;
    const shows = editorNote({ id: "mira", title: "Mira Voss", pictures: ["images/oskmark.png"] });
    expect(await said([shows])).toContain("In a note it can be 4 MB at most");
  });

  it("finds by note, and filters", async () => {
    render(<Harness start={testSet()} />);
    await row("raven.webp");
    const list = () => screen.getByRole("list", { name: "Pictures" }).textContent;
    fireEvent.change(screen.getByLabelText("Find a picture"), { target: { value: "mira" } });
    expect(list()).toContain("raven.webp");
    expect(list()).not.toContain("spare.png");
    fireEvent.change(screen.getByLabelText("Find a picture"), { target: { value: "" } });
    fireEvent.click(screen.getByLabelText("Only those not used"));
    expect(list()).toContain("spare.png");
    expect(list()).not.toContain("raven.webp");
  });

  it("credits a picture, and shows or hides every credit in one step", async () => {
    render(<Harness start={runCommand(testSet(), setCredits(Q, { badges: false }))} />);
    const field = await screen.findByLabelText("Credit for raven.webp");
    fireEvent.change(field, { target: { value: "Art by Nib" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(now().assetCredits["images/raven.webp"].credit).toBe("Art by Nib");
    labels.length = 0;
    click("Hide all credits");
    expect(labels).toEqual(["Hide all credits"]);
    expect(now().assetCredits["images/raven.webp"].enabled).toBe(false);
    expect(screen.getByText(/shows no credit on any picture/)).toBeTruthy();
    click("Turn it on");
    expect(now().credits.badges).toBe(true);
    expect(screen.queryByText(/shows no credit on any picture/)).toBeNull();
  });

  it("names what still uses a picture instead of deleting it", async () => {
    render(<Harness start={testSet()} />);
    await row("raven.webp");
    click("Delete raven.webp");
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("Take it out of these first");
    expect(within(ask).queryByRole("button", { name: "Delete picture" })).toBeNull();
    fireEvent.click(within(ask).getByRole("button", { name: "Mira Voss" }));
    expect(opened).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(deleted).not.toHaveBeenCalled();
    click("Delete spare.png");
    fireEvent.click(await screen.findByRole("button", { name: "Delete picture" }));
    await waitFor(() => expect(deleted).toHaveBeenCalledWith("quessaly/_atlas/images/spare.png"));
  });
});

describe("deleting, in the store", () => {
  const SPARE = "quessaly/_atlas/images/spare.png";
  const HASKEL = "quessaly/npcs/haskel-thimbleby.md";
  let server: ReturnType<typeof editorServer>;
  let store: EditorStore;
  const ready = () => {
    const s = store.getState();
    if (s.status !== "ready") throw new Error("not ready");
    return s;
  };
  beforeEach(async () => {
    server = editorServer();
    fs.copyFileSync(server.at("quessaly/_atlas/images/oskmark.png"), server.at(SPARE));
    store = new EditorStore(
      server.api,
      async (p) =>
        `sha256:${createHash("sha256")
          .update(new Uint8Array(fs.readFileSync(server.at(p))))
          .digest("hex")}`,
    );
    await store.load();
  });
  afterEach(async () => {
    cleanup();
    await server.close();
  });

  it("is one step, with undo and redo, and keeps the credit", async () => {
    store.run("Credit a picture", credit("images/spare.png", "Nib"));
    const before = ready().pictures;
    expect(await store.deletePicture(SPARE)).toBeNull();
    expect(server.has(SPARE)).toBe(false);
    expect(ready().undo).toBe("Delete picture");
    expect(ready().pictures).toBe(before + 1);
    expect(await store.undo()).toBeNull();
    expect(server.has(SPARE)).toBe(true);
    expect(ready()).toMatchObject({ undo: "Credit a picture", redo: "Delete picture" });
    expect(world(ready().set).assetCredits!["images/spare.png"].credit).toBe("Nib");
    expect(await store.redo()).toBeNull();
    expect(server.has(SPARE)).toBe(false);
    expect(ready()).toMatchObject({ undo: "Delete picture", redo: null });
  });

  it("refuses one that a note uses which was only just typed", async () => {
    await store.openNote(HASKEL);
    store.typeNote(HASKEL, withNoteBody(ready().texts.get(HASKEL)!, "![[spare.png]]"));
    expect(await store.deletePicture(SPARE)).toContain("Haskel Thimbleby");
    expect(server.has(SPARE)).toBe(true);
    expect(ready().undo).toBe("Edit note");
  });

  it("refuses when the disk has a use this window doesn't know of", async () => {
    server.put("quessaly/npcs/new.md", "---\ntitle: New Face\n---\n\n![[spare.png]]\n");
    expect(await store.deletePicture(SPARE)).toContain("New Face");
    expect(server.has(SPARE)).toBe(true);
    expect(ready().undo).toBeNull();
  });

  it("brings it back when it was put in a note on its way out", async () => {
    await store.openNote(HASKEL);
    const { trash } = server.api;
    server.api.trash = async (image, restore, ifUnused) => {
      await trash(image, restore, ifUnused);
      if (!restore) {
        store.typeNote(HASKEL, withNoteBody(ready().texts.get(HASKEL)!, "![[spare.png]]"));
      }
    };
    expect(await store.deletePicture(SPARE)).toContain("Haskel Thimbleby");
    expect(server.has(SPARE)).toBe(true);
    expect(ready().undo).toBe("Edit note");
  });

  it("an undo that never can be is said once, and what came before can still be undone", async () => {
    store.run("Credit a picture", credit("images/spare.png", "Nib"));
    await store.deletePicture(SPARE);
    server.put(SPARE, "another");
    expect(await store.undo()).toContain("exists again");
    expect(ready().undo).toBe("Credit a picture");
    expect(server.read(SPARE)).toBe("another");
  });
});
