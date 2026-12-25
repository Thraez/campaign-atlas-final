/** The Sync and Paste notes panels, and the store's import steps (R-65). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import type {
  ImportCheck,
  ImportLine,
  ImportPick,
  ImportRequest,
  ImportResult,
  ImportRunSummary,
  ImportStatus,
} from "@/atlas/sync/importLine";
import { ApiError, type EditorApi, type EditorNote } from "@/editor/api";
import type { ImportApi } from "@/editor/importApi";
import { makeIgnore } from "@/atlas/import/ignoreRules";
import * as c from "@/editor/model/commands";
import { MapTreePanel } from "@/editor/panels/MapTreePanel";
import { PasteNotesPanel } from "@/editor/panels/PasteNotesPanel";
import { SyncPanel } from "@/editor/panels/SyncPanel";
import { EditorStore } from "@/editor/store";

const saved = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("@/atlas/sync/useSyncSettings", () => ({
  loadSettings: async () => saved.settings,
  saveSettings: async (s: Record<string, unknown>) => {
    saved.settings = s;
  },
}));

const line = (over: Partial<ImportLine>): ImportLine => ({
  key: "03_Entities/Pip.md",
  what: "new",
  title: "Pip Sorrel",
  id: "pip-sorrel",
  type: "npc",
  path: "quessaly/npcs/pip-sorrel.md",
  visibility: "dm",
  canTick: true,
  ticked: true,
  stamp: "s1",
  ...over,
});
const note = (id: string, title: string): EditorNote => ({
  id,
  title,
  path: `quessaly/places/${id}.md`,
  hash: id,
  secret: false,
  synced: false,
  links: [],
  playerLinks: [],
  pictures: [],
  aliases: [],
  tags: [],
  type: "npc",
  world: "quessaly",
  visibility: "dm",
});
const WORLDS = [
  { id: "quessaly", name: "Quessaly" },
  { id: "skerrow", name: "Skerrow" },
];

/** The invented vault's top folders and the notes in them. */
const VAULT = {
  "03_Entities": ["Pip.md", "Mara.md", "minor/Tam.md", "minor/Oda.md"],
  "01_Lore": ["Tides.md"],
  "10_DMNotesAndSecrets": ["Plan.md"],
  Sketches: ["Loose.md", "old/Kept.md"],
};

let status: ImportStatus;
let check: ImportCheck;
let notes: EditorNote[];
let writes: number;
const run: ImportRunSummary = {
  id: "1-a",
  at: "2026-12-23T10:00:00.000Z",
  world: "quessaly",
  kind: "sync",
  count: 1,
  undone: false,
};
const result: ImportResult = {
  run,
  created: 1,
  updated: 0,
  renamed: 0,
  removed: 0,
  skippedImages: 0,
  stale: [],
};

let api: { [K in keyof ImportApi]: ReturnType<typeof vi.fn> } & ImportApi;
let store: EditorStore;
const readNote = vi.fn<EditorApi["note"]>();

beforeEach(async () => {
  saved.settings = {};
  status = { canSync: true, last: null };
  check = { lines: [line({})], unchanged: 0, folders: ["lore", "npcs"] };
  notes = [];
  writes = 0;
  api = {
    status: vi.fn(async () => status),
    vaultFolders: vi.fn(async (_vault: string, ignore: readonly string[]) => {
      const ignored = makeIgnore([...ignore]);
      return Object.entries(VAULT).map(([name, files]) => ({
        name,
        noteCount: files.length,
        toRead: files.filter((f) => !ignored(`${name}/${f}`)).length,
      }));
    }),
    check: vi.fn(async (_req: ImportRequest) => check),
    commit: vi.fn(async (_req: ImportRequest, _picks: ImportPick[]) => result),
    undo: vi.fn(async (_id: string, undo: boolean) => ({ ...run, undone: undo })),
  };
  const files = [
    "_atlas/atlas.yaml",
    "_atlas/campaigns/main.yaml",
    "_atlas/campaigns/sandbox.yaml",
    "quessaly/_atlas/world.yaml",
    "skerrow/_atlas/world.yaml",
  ].map((p) => ({
    path: p,
    text: fs.readFileSync(path.join("content-next", p), "utf8"),
    hash: p,
  }));
  const editor: EditorApi = {
    source: async () => ({ hosting: "public", folders: [], files }),
    notes: async () => notes,
    write: async (list) => {
      writes++;
      return list.map((f) => ({ path: f.path, hash: `${f.path}${writes}` }));
    },
    upload: () => Promise.reject(new Error("no")),
    aside: async () => {},
    trash: async () => {},
    note: readNote,
    images: async () => [],
  };
  store = new EditorStore(editor, async () => "h", api);
  await store.load();
});
afterEach(cleanup);

const ready = () => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error("not ready");
  return s;
};

describe("Sync", () => {
  const open = (over: Partial<Parameters<typeof SyncPanel>[0]> = {}) => {
    const onPlace = vi.fn();
    render(
      <SyncPanel
        store={store}
        api={api}
        worlds={WORLDS}
        world="quessaly"
        unplaced={[note("pip-sorrel", "Pip Sorrel"), note("other", "Other")]}
        onPlace={onPlace}
        onClose={() => {}}
        {...over}
      />,
    );
    return { onPlace };
  };
  const typeVault = async () => {
    const box = await screen.findByLabelText("Vault folder on this computer");
    await waitFor(() => expect(box).toBeEnabled());
    fireEvent.change(box, { target: { value: '"C:\\Invented vault"' } });
    fireEvent.blur(box);
    await screen.findByLabelText(/03_Entities/);
  };
  const press = async (name: string | RegExp) => {
    const b = await screen.findByRole("button", { name });
    await waitFor(() => expect(b).toBeEnabled());
    fireEvent.click(b);
  };

  it("names the notes it didn't read, and the pictures it left out (R-106)", async () => {
    check = { ...check, unread: ["01_Lore/Long.md"] };
    const leftOut = [{ note: "Pip Sorrel", picture: "map.png", why: "too-large" as const }];
    api.commit.mockResolvedValueOnce({ ...result, skippedImages: 1, leftOut });
    open();
    await typeVault();
    await press("Check");
    expect(await screen.findByText(/^Not read, .*01_Lore\/Long\.md/)).toBeInTheDocument();
    await press("Sync 1 note");
    expect(await screen.findByText("Pip Sorrel: map.png (larger than 6 MB)")).toBeInTheDocument();
  });

  it("checks the usual folders, syncs what is ticked, and places the new notes", async () => {
    const { onPlace } = open();
    await typeVault();
    expect(api.vaultFolders).toHaveBeenCalledWith("C:\\Invented vault", []);
    expect(screen.getByLabelText(/01_Lore/)).toBeChecked();
    expect(screen.getByLabelText(/01_Lore/).closest("label")).toHaveTextContent("Players");
    expect(screen.getByLabelText(/Sketches/)).not.toBeChecked();
    expect(screen.queryByLabelText(/10_DMNotes/)).toBeNull();

    await press("Check");
    expect(await screen.findByLabelText(/Pip Sorrel/)).toBeChecked();
    expect(saved.settings).toMatchObject({ vaultPath: "C:\\Invented vault" });

    await press("Sync 1 note");
    expect(await screen.findByText("1 new.")).toBeInTheDocument();
    expect(api.commit).toHaveBeenCalledWith(
      {
        world: "quessaly",
        vault: { root: "C:\\Invented vault", folders: ["03_Entities", "01_Lore"], ignore: [] },
      },
      [{ key: "03_Entities/Pip.md", stamp: "s1" }],
    );
    expect(ready().undo).toBe("Sync 1 note");
    expect(screen.getByText("1 note on no map yet.")).toBeInTheDocument();
    await press("Place them");
    expect(onPlace).toHaveBeenCalled();
    await press("Undo this sync");
    await waitFor(() => expect(api.undo).toHaveBeenCalledWith("1-a", true));
    expect(ready().undo).toBeNull();
  });

  it("asks if it is the right folder when none of the vault's notes are in it (R-97)", async () => {
    check = { lines: [], unchanged: 0, folders: [], otherVault: true };
    open();
    await typeVault();
    await press("Check");
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing is taken as deleted");
    expect(screen.queryByText(/Nothing to do/)).toBeNull();
  });

  it("says why each note is held, and Tick all leaves those and gone notes alone", async () => {
    check = {
      unchanged: 3,
      folders: [],
      lines: [
        line({}),
        line({ key: "b", title: "Bel", id: "bel", ticked: false }),
        line({ key: "e", title: "Edited", hold: "local-edits", ticked: false, what: "update" }),
        line({
          key: "s",
          title: "Secret",
          hold: "vault-more-secret",
          localEdits: true,
          was: "player",
          stale: true,
          what: "update",
          ticked: false,
        }),
        line({
          key: "w",
          title: "Elsewhere",
          hold: "id-in-other-world",
          otherWorld: "skerrow",
          canTick: false,
          ticked: false,
        }),
        line({ key: "g", title: "Lost", what: "gone", uses: 2, ticked: false }),
        line({ key: "r", title: "Moved", what: "rename", renamedFrom: "a/Old.md" }),
      ],
    };
    open();
    await typeVault();
    await press("Check");
    expect(await screen.findByText(/You edited it here since the last sync/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Secret/).closest("li")).toHaveTextContent(
      /DM only \(was: Players\).*keeps it from them.*written or changed in the atlas.*set per campaign/,
    );
    expect(screen.getByLabelText(/Elsewhere/)).toBeDisabled();
    expect(screen.getByText(/The world "skerrow" already has/)).toBeInTheDocument();
    expect(screen.getByText(/Your maps use it in 2 places/)).toBeInTheDocument();
    expect(screen.getByText(/it was a\/Old\.md/)).toBeInTheDocument();
    expect(screen.getByText(/3 notes skipped/)).toBeInTheDocument();
    await press("Tick all");
    expect(screen.getByRole("button", { name: "Sync 3 notes" })).toBeEnabled();
    expect(screen.getByLabelText(/Lost/)).not.toBeChecked();
    expect(screen.getByLabelText(/Edited/)).not.toBeChecked();
  });

  it("shows what ticking does to the text, and types by the names the editor uses (R-87)", async () => {
    check = {
      unchanged: 0,
      folders: [],
      lines: [
        line({
          key: "a",
          title: "Mine",
          type: "location",
          what: "update",
          text: { now: "Stays.\nOld words.", after: "Stays.\nNew words." },
        }),
      ],
    };
    open();
    await typeVault();
    await press("Check");
    expect((await screen.findByLabelText(/Mine/)).closest("li")).toHaveTextContent(/Location,/);
    fireEvent.click(screen.getByRole("button", { name: /^See what changes in the text of Mine/ }));
    expect(screen.getByLabelText("Goes away")).toHaveTextContent(/^Old words\.$/);
    expect(screen.getByLabelText("Comes in its place")).toHaveTextContent(/^New words\.$/);
  });

  it("ticks the overwrites when asked, but none that changes who sees the note", async () => {
    check = {
      unchanged: 0,
      folders: [],
      lines: [
        line({ key: "a", title: "Mine", hold: "local-edits", ticked: false, what: "update" }),
        line({ key: "b", title: "Ours", hold: "written-here", ticked: false, what: "update" }),
        line({
          key: "c",
          title: "Shown",
          hold: "written-here",
          ticked: false,
          what: "update",
          was: "dm",
          visibility: "player",
        }),
        line({ key: "d", title: "Clash", hold: "type-conflict", ticked: false, what: "update" }),
      ],
    };
    open();
    await typeVault();
    await press("Check");
    await press("Tick all overwrites (2)");
    expect(screen.getByLabelText(/Mine/)).toBeChecked();
    expect(screen.getByLabelText(/Ours/)).toBeChecked();
    expect(screen.getByLabelText(/Shown/)).not.toBeChecked();
    expect(screen.getByLabelText(/Clash/)).not.toBeChecked();
  });

  it("changes what a new note becomes, and syncs that", async () => {
    check.lines = [line({}), line({ key: "u", title: "Known", what: "update" })];
    open();
    await typeVault();
    await press("Check");
    await press(/Change type.* of Pip Sorrel/);
    expect(screen.queryByRole("button", { name: /of Known/ })).toBeNull();
    fireEvent.click(screen.getByLabelText(/Known/));
    check = { ...check, lines: [line({ visibility: "player", stamp: "s2" }), check.lines[1]] };
    fireEvent.change(screen.getByLabelText("Who sees it"), { target: { value: "player" } });
    const choices = { "03_Entities/Pip.md": { visibility: "player" } };
    await waitFor(() =>
      expect(api.check).toHaveBeenLastCalledWith(expect.objectContaining({ choices })),
    );
    await press("Sync 1 note");
    await waitFor(() => expect(api.commit).toHaveBeenCalled());
    const [req, picks] = api.commit.mock.calls[0];
    expect(req.choices).toEqual(choices);
    expect(picks).toEqual([{ key: "03_Entities/Pip.md", stamp: "s2" }]);
  });

  it("lets in a note that only stopped the build for players, and ticks it", async () => {
    const problem = "Players see this note, and its text points at a file (map.png).";
    check.lines = [
      line({ visibility: "player", hold: "wont-build", problem, canTick: false, ticked: false }),
    ];
    open();
    await typeVault();
    await press("Check");
    expect(
      await screen.findByText(new RegExp("points at a file.*Change it in Obsidian")),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync 0 notes" })).toBeDisabled();
    await press(/Change type.* of Pip Sorrel/);
    check = { ...check, lines: [line({ visibility: "dm", ticked: true })] };
    fireEvent.change(screen.getByLabelText("Who sees it"), { target: { value: "dm" } });
    expect(await screen.findByRole("button", { name: "Sync 1 note" })).toBeEnabled();
  });

  it("keeps a list of what to skip, and uses it", async () => {
    saved.settings = { vaultPath: "/vault", ignoreGlobs: ["Sketches"] };
    open();
    const box = await screen.findByLabelText("Folder or file to skip");
    await waitFor(() => expect(box).toBeEnabled());
    fireEvent.change(box, { target: { value: " Old ideas " } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(saved.settings.ignoreGlobs).toEqual(["Sketches", "Old ideas"]));
    await press("Read Sketches again");
    await waitFor(() => expect(saved.settings.ignoreGlobs).toEqual(["Old ideas"]));
    await press("Check");
    await waitFor(() => expect(api.check).toHaveBeenCalled());
    expect(api.check.mock.calls[0][0].vault.ignore).toEqual(["Old ideas"]);
    expect(saved.settings).toMatchObject({ vaultPath: "/vault", ignoreGlobs: ["Old ideas"] });
  });

  it("shows a skipped folder as skipped, and doesn't ask for it (R-89)", async () => {
    saved.settings = {
      vaultPath: "/vault",
      candidateFolders: ["01_Lore", "Sketches"],
      ignoreGlobs: ["sketches"],
    };
    open();
    const box = await screen.findByRole("checkbox", { name: /^Sketches/ });
    await waitFor(() => expect(box).toBeDisabled());
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleName(/Skipped: it is under Never read/);
    await press("Check");
    await waitFor(() => expect(api.check).toHaveBeenCalled());
    expect(api.check.mock.calls[0][0].vault.folders).toEqual(["01_Lore"]);
    // Off the list, it is ticked again as it was.
    await press("Read sketches again");
    await waitFor(() => expect(box).toBeChecked());
  });

  it("still reads a folder when only its loose notes are skipped (R-89)", async () => {
    saved.settings = {
      vaultPath: "/vault",
      candidateFolders: ["Sketches"],
      ignoreGlobs: ["Sketches/*.md"],
    };
    open();
    const box = await screen.findByRole("checkbox", { name: /^Sketches/ });
    await waitFor(() => expect(box).toBeEnabled());
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleName(/1 note\. New ones/);
    await press("Check");
    await waitFor(() => expect(api.check).toHaveBeenCalled());
    expect(api.check.mock.calls[0][0].vault.folders).toEqual(["Sketches"]);
  });

  it("only checks while the atlas is public, and says what has to happen", async () => {
    status = { canSync: false, last: null };
    open();
    expect(await screen.findByText(/Sync is off for now/)).toBeInTheDocument();
    expect(screen.getByText(/has to be made private/)).toBeInTheDocument();
    await typeVault();
    await press("Check");
    expect(await screen.findByRole("button", { name: "Sync 1 note" })).toBeDisabled();
  });

  it("needs a world, and says when there is nothing to do or the vault isn't there", async () => {
    check = { lines: [], unchanged: 5, folders: [] };
    open({ world: "" });
    await typeVault();
    expect(screen.getByRole("button", { name: "Check" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Goes to the world"), { target: { value: "skerrow" } });
    await press("Check");
    expect(await screen.findByText(/Nothing to do/)).toBeInTheDocument();
    api.check.mockRejectedValueOnce(new ApiError(400, "There is no folder at that path."));
    await press("Check");
    expect(await screen.findByRole("alert")).toHaveTextContent("no folder at that path");
    expect(screen.queryByText(/Nothing to do/)).toBeNull();
  });

  it("remembers the vault and offers to undo the last sync; a refusal is said", async () => {
    saved.settings = { vaultPath: "/vault", candidateFolders: ["Sketches"] };
    status = { canSync: true, last: run };
    open();
    expect(await screen.findByLabelText(/Sketches/)).toBeChecked();
    expect(screen.getByLabelText(/03_Entities/)).not.toBeChecked();
    api.undo.mockRejectedValueOnce(
      new ApiError(409, "Can't undo this import: x.md changed since."),
    );
    await press("Undo it");
    expect(await screen.findByRole("alert")).toHaveTextContent("changed since");
  });
});

describe("Paste notes", () => {
  const open = (isPublic = true) =>
    render(
      <PasteNotesPanel
        store={store}
        api={api}
        worlds={WORLDS}
        world="quessaly"
        isPublic={isPublic}
        unplaced={[]}
        onPlace={() => {}}
        onClose={() => {}}
      />,
    );
  beforeEach(() => {
    api.check.mockImplementation(async (req: ImportRequest) => ({
      unchanged: 0,
      folders: ["lore", "npcs"],
      lines: req.drafts!.map((d) =>
        line({
          key: d.key,
          title: d.title ?? d.filename.replace(".md", ""),
          type: d.type ?? "lore",
          visibility: d.visibility ?? "dm",
          path: `quessaly/${d.folder ?? "lore"}/x.md`,
          stamp: JSON.stringify(d),
        }),
      ),
    }));
  });

  it("shows what pasted text becomes, DM only, lets the DM change it, and imports it", async () => {
    open();
    expect(screen.getByText(/public on the internet/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Paste a note's text"), {
      target: { value: "---\ntags: [x]\n---\n# The Low Bridge\nIt creaks.\n" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add this text" }));
    expect(screen.getByLabelText("Title")).toHaveValue("The Low Bridge");
    expect(screen.getByLabelText("Who sees it")).toHaveValue("dm");
    fireEvent.change(screen.getByLabelText("Who sees it"), { target: { value: "player" } });
    fireEvent.change(await screen.findByLabelText("Type"), { target: { value: "npc" } });
    await waitFor(() =>
      expect(within(screen.getByLabelText("Folder")).getAllByRole("option")).toHaveLength(2),
    );
    fireEvent.change(screen.getByLabelText("Folder"), { target: { value: "npcs" } });
    const button = screen.getByRole("button", { name: /^Import \d/ });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByText("1 new.")).toBeInTheDocument();
    const [req, picks] = api.commit.mock.calls[0];
    expect(req.drafts[0]).toMatchObject({ visibility: "player", type: "npc", folder: "npcs" });
    expect(picks).toEqual([{ key: "note-1", stamp: JSON.stringify(req.drafts[0]) }]);
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  it("goes to the notes that were just added (R-93)", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      open();
      for (const text of ["First words", "Second words"]) {
        fireEvent.change(screen.getByLabelText("Paste a note's text"), { target: { value: text } });
        fireEvent.click(screen.getByRole("button", { name: "Add this text" }));
        const list = await screen.findByRole("heading", { name: text });
        expect(scroll.mock.contexts.at(-1)).toBe(document.activeElement);
        expect(document.activeElement).toContainElement(list);
      }
      expect(scroll).toHaveBeenCalledTimes(2);
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("takes dropped .md files, leaves others out, and waits for a tick on a held note", async () => {
    api.check.mockImplementation(async (req: ImportRequest) => ({
      unchanged: 0,
      folders: [],
      lines: req.drafts!.map((d) =>
        line({ key: d.key, what: "update", hold: "written-here", ticked: false, was: "dm" }),
      ),
    }));
    open(false);
    expect(screen.queryByText(/public on the internet/)).toBeNull();
    // jsdom's File has no text().
    const pip = Object.assign(new File(["Hi"], "Pip.md"), { text: async () => "Hi" });
    const files = [pip, new File(["x"], "map.png")];
    fireEvent.drop(screen.getByRole("button", { name: /Drop .md files/ }), {
      dataTransfer: { files },
    });
    expect(await screen.findByText(/The others were left out/)).toBeInTheDocument();
    expect(await screen.findByText(/The atlas has its own note/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Who sees it")).toBeNull();
    expect(screen.getByRole("button", { name: "Import 0 notes" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Import Pip Sorrel"));
    expect(screen.getByRole("button", { name: "Import 1 note" })).toBeEnabled();
  });
});

describe("the store", () => {
  const req: ImportRequest = { world: "quessaly", drafts: [] };

  it("makes an import one undo step among the others, and reads the notes again", async () => {
    store.run("Rename", c.updateMap(c.allMaps(ready().set)[0].map.id, { name: "Renamed" }));
    notes = [note("pip", "Pip")];
    await store.importNotes("Sync 1 note", req, []);
    expect(writes).toBe(1);
    expect(ready().notes).toHaveLength(1);
    notes = [];
    expect(await store.undo()).toBeNull();
    expect(store.importUndone("1-a")).toBe(true);
    expect(ready()).toMatchObject({ undo: "Rename", redo: "Sync 1 note", notes: [] });
    await store.undo();
    expect(ready().undo).toBeNull();
    await store.redo();
    await store.redo();
    expect(api.undo).toHaveBeenLastCalledWith("1-a", false);
    expect(ready().undo).toBe("Sync 1 note");
  });

  it("shows an opened note as the import wrote it, and as it was after Undo", async () => {
    const disk = { text: "# Pip\n\nOld.\n", hash: "old" };
    readNote.mockImplementation(async (p) => ({ path: p, ...disk }));
    notes = [note("pip", "Pip")];
    notes[0].hash = "old";
    await store.refresh();
    const { path: file } = notes[0];
    expect(await store.openNote(file)).toBeNull();
    Object.assign(disk, { text: "# Pip\n\nNew.\n", hash: "new" });
    notes = [{ ...notes[0], hash: "new" }];
    await store.importNotes("Sync 1 note", req, []);
    expect(ready().texts.get(file)).toContain("New.");
    Object.assign(disk, { text: "# Pip\n\nOld.\n", hash: "old" });
    notes = [{ ...notes[0], hash: "old" }];
    expect(await store.undo()).toBeNull();
    expect(ready().texts.get(file)).toContain("Old.");
    expect(ready().save.kind).toBe("saved");
  });

  it("drops an import that can't be undone any more, but keeps it when the server is away", async () => {
    await store.importNotes("Sync 1 note", req, []);
    api.undo.mockRejectedValueOnce(new ApiError(0, "away"));
    expect(await store.undo()).toBe("away");
    expect(ready().undo).toBe("Sync 1 note");
    api.undo.mockRejectedValueOnce(new ApiError(409, "changed since"));
    expect(await store.undo()).toBe("changed since");
    expect(ready().undo).toBeNull();
  });
});

it("the map tree opens at the notes on no map", () => {
  render(
    <MapTreePanel
      set={ready().set}
      here={null}
      verdicts={null}
      unplaced={[note("pip", "Pip")]}
      toUnplaced
      onOpen={() => {}}
      onNest={() => {}}
      onNewNote={() => undefined}
      onWorld={() => undefined}
      onToOcean={() => {}}
      onPlaceNote={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByRole("button", { name: /Pip/ })).toHaveFocus();
});
