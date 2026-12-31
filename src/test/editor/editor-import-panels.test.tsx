/** The Sync and Paste notes panels, and the store's import steps (R-65). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import fs from "node:fs";
import { toast } from "sonner";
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
import { setVaultFolders } from "@/editor/model/world";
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

const insideOf = (name: string, files: readonly string[]) => [
  ...new Set(files.filter((f) => f.includes("/")).map((f) => `${name}/${f.split("/")[0]}`)),
];

let status: ImportStatus;
let check: ImportCheck;
let notes: EditorNote[];
/** Writes of this test's store: one that was still saving when its test ended has its own count. */
let writes: { n: number };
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
  const mine = (writes = { n: 0 });
  api = {
    status: vi.fn(async () => status),
    vaultFolders: vi.fn(async (_vault: string, ignore: readonly string[]) => {
      const ignored = makeIgnore([...ignore]);
      return Object.entries(VAULT).map(([name, files]) => ({
        name,
        noteCount: files.length,
        toRead: files.filter((f) => !ignored(`${name}/${f}`)).length,
        inside: insideOf(name, files),
        // One has only a picture in it.
        all: [...insideOf(name, files), ...(name === "01_Lore" ? ["01_Lore/Images"] : [])],
      }));
    }),
    check: vi.fn(async (_req: ImportRequest) => check),
    removeVault: vi.fn(async () => []),
    commit: vi.fn(async (_req: ImportRequest, _picks: ImportPick[]) => result),
    remember: vi.fn(async () => {}),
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
      mine.n++;
      return list.map((f) => ({ path: f.path, hash: `${f.path}${mine.n}` }));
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
    await screen.findByText(/^(Who gets the notes of each folder|Choose a world first\.)$/);
  };
  /** Who gets a folder's notes. */
  const who = (folder: string) => screen.getByRole("combobox", { name: folder });
  const savedFolders = (world = "quessaly") => ready().set.worlds.get(world)!.vaultFolders;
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
    expect(who("01_Lore")).toHaveValue("players");
    expect(who("03_Entities")).toHaveValue("dm");
    // Read, but for the DM only, as the text below the list says.
    expect(who("Sketches")).toHaveValue("dm");
    expect(screen.queryByLabelText(/10_DMNotes/)).toBeNull();

    await press("Check");
    expect(await screen.findByLabelText(/Pip Sorrel/)).toBeChecked();
    expect(saved.settings).toMatchObject({ vaultPath: "C:\\Invented vault" });

    await press("Sync 1 note");
    expect(await screen.findByText("1 new.")).toBeInTheDocument();
    expect(api.commit).toHaveBeenCalledWith(
      {
        world: "quessaly",
        vault: { root: "C:\\Invented vault", folders: [], ignore: [] },
      },
      [{ key: "03_Entities/Pip.md", stamp: "s1" }],
    );
    expect(ready().undo).toBe("Sync 1 note");
    expect(screen.getByText("1 note on no map yet.")).toBeInTheDocument();
    await press("Place them");
    expect(onPlace).toHaveBeenCalled();
    await press("Undo this sync");
    await waitFor(() => expect(api.undo).toHaveBeenCalledWith("1-a", true));
    expect(ready().undo).toBe("Who gets your vault's folders");
  });

  it("one click on Check does it with the folder just typed (R-131)", async () => {
    open();
    const box = await screen.findByLabelText("Vault folder on this computer");
    await waitFor(() => expect(box).toBeEnabled());
    const button = screen.getByRole("button", { name: "Check" });
    expect(button).toBeDisabled();
    act(() => box.focus());
    fireEvent.change(box, { target: { value: "C:\\Invented vault" } });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(await screen.findByLabelText(/Pip Sorrel/)).toBeChecked();
    expect(api.check).toHaveBeenCalledTimes(1);
    await act(async () => void (await store.saveFirst()));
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

  it("marks what players don't get in the text, also when only that changes (R-131)", async () => {
    const [now, after] = [
      "Open.\nWas hidden.\nSame.",
      "Open.\nWas hidden.\n%%Lies.\nMore.%% Seen.",
    ];
    const at = after.indexOf("%%");
    const text = {
      now,
      after,
      hiddenNow: [{ start: 6, end: 17 }],
      hidden: [{ start: at, end: after.lastIndexOf("%%") + 2 }],
    };
    check = { unchanged: 0, folders: [], lines: [line({ title: "Mine", what: "update", text })] };
    open();
    await typeVault();
    await press("Check");
    fireEvent.click(await screen.findByRole("button", { name: /^See what changes in the text/ }));
    expect(screen.getByLabelText("Goes away").textContent).toBe(
      "Hidden from players:Was hidden.\nSame.",
    );
    // Once for the part, over its lines; what is after it is plain.
    expect(screen.getByLabelText("Comes in its place").textContent).toBe(
      "Was hidden.\nHidden from players:%%Lies.\nMore.%% Seen.",
    );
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
    await waitFor(() => expect(who("Sketches")).toBeDisabled());
    expect(who("Sketches")).toHaveAccessibleDescription(/Skipped: it is under Never read/);
    await press("Check");
    await waitFor(() => expect(api.check).toHaveBeenCalled());
    expect(api.check.mock.calls[0][0].vault.ignore).toEqual(["sketches"]);
    // Off the list, it is read again as it was.
    await press("Read sketches again");
    await waitFor(() => expect(who("Sketches")).toBeEnabled());
    expect(who("Sketches")).toHaveValue("dm");
  });

  it("still reads a folder when only its loose notes are skipped (R-89)", async () => {
    saved.settings = {
      vaultPath: "/vault",
      candidateFolders: ["Sketches"],
      ignoreGlobs: ["Sketches/*.md"],
    };
    open();
    await screen.findByLabelText("Sketches");
    await waitFor(() => expect(who("Sketches")).toBeEnabled());
    expect(who("Sketches")).toHaveAccessibleDescription(/^1 note/);
  });

  describe("who gets each folder (R-118)", () => {
    it("saves what it started with at the first check, before the server reads it", async () => {
      open();
      await typeVault();
      expect(savedFolders()).toBeUndefined();
      expect(writes.n).toBe(0);
      api.check.mockImplementationOnce(async () => {
        expect(writes.n).toBeGreaterThan(0);
        return check;
      });
      await press("Check");
      await screen.findByLabelText(/Pip Sorrel/);
      expect(savedFolders()).toEqual({ "03_Entities": "dm", "01_Lore": "players", Sketches: "dm" }); // prettier-ignore
      expect(api.check.mock.calls[0][0].vault).not.toHaveProperty("sees");
    });

    it("starts with what the world's notes remember, not with ticks of another time (R-118)", async () => {
      saved.settings = { vaultPath: "/vault", candidateFolders: ["03_Entities"] };
      status = { ...status, syncedFolders: { quessaly: { "01_Lore": "players" } } };
      open();
      await waitFor(() => expect(who("01_Lore")).toHaveDisplayValue("Players"));
      await press("Check");
      expect(savedFolders()).toMatchObject({ "01_Lore": "players", "03_Entities": "dm", Sketches: "skip" }); // prettier-ignore
    });

    it("can choose for a folder with only pictures, and forget a lost one", async () => {
      store.run("x", setVaultFolders("quessaly", { "01_Lore": "players" }));
      saved.settings = { vaultPath: "/vault", ignoreGlobs: ["01_Lore/Plots", "Old"] };
      check = { ...check, lostFolders: ["01_Lore/Plots"], unsureFolders: ["01_Lore/Images"] };
      open();
      await waitFor(() => expect(who("01_Lore")).toBeInTheDocument());
      await press("Check");
      expect(await screen.findByText(/hidden folder 01_Lore\/Plots is gone.*01_Lore\/Images is DM only/)).toBeInTheDocument(); // prettier-ignore
      expect(who("01_Lore/Images")).toHaveDisplayValue("DM only for now");
      fireEvent.change(who("01_Lore/Images"), { target: { value: "players" } });
      expect(savedFolders()).toEqual({ "01_Lore": "players", "01_Lore/Images": "players" });
      expect(screen.queryByText(/Not in your vault now/)).toBeNull();
      await press("Check");
      await press("Forget 01_Lore/Plots");
      api.check.mockImplementation(async (req: ImportRequest) =>
        req.vault!.forget ? { ...check, lostFolders: undefined, unsureFolders: undefined } : check,
      );
      await press("Give them to players");
      await waitFor(() => expect(api.check).toHaveBeenCalledTimes(5));
      expect(api.check.mock.lastCall![0].vault).toMatchObject({ forget: ["01_Lore/Plots"] });
      // What is never read stays so.
      expect(saved.settings.ignoreGlobs).toEqual(["01_Lore/Plots", "Old"]);
      await waitFor(() => expect(screen.queryByText(/hidden folder/)).toBeNull());
      await act(async () => void (await store.saveFirst()));
    });

    it("saves a change as one undo step, and takes the old list away", async () => {
      open();
      await typeVault();
      await press("Check");
      await screen.findByLabelText(/Pip Sorrel/);
      fireEvent.change(who("03_Entities"), { target: { value: "players" } });
      expect(screen.queryByLabelText(/Pip Sorrel/)).toBeNull();
      expect(savedFolders()).toMatchObject({ "03_Entities": "players" });
      expect(savedFolders("skerrow")).toBeUndefined();
      expect(ready().undo).toBe("Who gets 03_Entities");
      await act(async () => void (await store.undo()));
      expect(who("03_Entities")).toHaveValue("dm");
    });

    it("lets a folder inside follow the one above, or have its own", async () => {
      open();
      await typeVault();
      expect(screen.queryByRole("combobox", { name: "03_Entities/minor" })).toBeNull();
      await press(/Folders inside \(1\).*03_Entities/);
      const minor = () => who("03_Entities/minor");
      expect(minor()).toHaveDisplayValue("As above: DM only");
      fireEvent.change(minor(), { target: { value: "players" } });
      expect(savedFolders()).toMatchObject({ "03_Entities/minor": "players" });
      // With its own choice it is always in sight.
      expect(minor()).toHaveValue("players");
      fireEvent.change(minor(), { target: { value: "" } });
      expect(savedFolders()).not.toHaveProperty("03_Entities/minor");
    });

    it("shows a new folder as DM only, says a chosen one is gone, and a damaged setting as DM only", async () => {
      store.run("x", setVaultFolders("quessaly", { "01_Tales": "players", Sketches: "dm" }));
      open();
      await typeVault();
      expect(who("01_Lore")).toHaveValue("dm");
      expect(who("01_Lore")).toHaveAccessibleDescription(/haven't chosen/);
      expect(screen.getByText(/Not in your vault now: 01_Tales/)).toBeInTheDocument();
      act(() => void store.run("x", setVaultFolders("quessaly", "players" as never)));
      expect(who("01_Lore")).toHaveValue("dm");
    });

    it("writes no folder names in a public atlas, but checks with what was chosen", async () => {
      status = { canSync: false, last: null };
      open();
      await typeVault();
      fireEvent.change(who("03_Entities"), { target: { value: "players" } });
      expect(who("03_Entities")).toHaveValue("players");
      await press("Check");
      await screen.findByLabelText(/Pip Sorrel/);
      expect(api.check.mock.calls[0][0].vault.sees).toMatchObject({ "03_Entities": "players" });
      expect(savedFolders()).toBeUndefined();
      expect(writes.n).toBe(0);
    });

    describe("Forget (R-118)", () => {
      const PLANS = "03_Entities/plans";
      const MINOR = "03_Entities/minor";
      const lost = {
        lostFolders: [PLANS],
        unsureFolders: [MINOR, `${MINOR}/deep`],
        unsureNotes: 2,
      };
      const before = { "03_Entities": "players", [PLANS]: "dm" };
      beforeEach(async () => {
        store.run("x", setVaultFolders("quessaly", before as never));
        await act(async () => void (await store.saveFirst()));
        writes.n = 0;
        api.check.mockImplementation(async (req: ImportRequest) =>
          req.vault!.forget ? check : { ...check, ...lost },
        );
        open();
        await typeVault();
        await press("Check");
        expect(
          await screen.findByText(/hidden folder 03_Entities\/plans is gone.*03_Entities\/minor is DM only/), // prettier-ignore
        ).toBeInTheDocument();
        await press(`Forget ${PLANS}`);
        await screen.findByRole("group", { name: `Forget ${PLANS}` });
      });
      afterEach(async () => {
        await act(async () => void (await store.saveFirst()));
      });
      const asked = () => within(screen.getByRole("group", { name: `Forget ${PLANS}` }));
      const forgets = () => api.check.mock.calls.filter(([r]) => r.vault!.forget);

      it("changes nothing by itself: it says what players would get, and the safe answer is first", async () => {
        expect(asked().getByRole("alert")).toHaveTextContent(
          "If you forget it, 03_Entities/minor goes by 03_Entities, which is for players. 2 notes in it would go to players.",
        );
        expect(asked().getAllByRole("button").map((b) => b.textContent)).toEqual(["Keep them DM only", "Give them to players", "Cancel"]); // prettier-ignore
        await waitFor(() =>
          expect(screen.getByRole("button", { name: "Keep them DM only" })).toHaveFocus(),
        );
        expect(savedFolders()).toEqual(before);
        expect(writes.n).toBe(0);
        expect(forgets()).toEqual([]);
        await press("Cancel");
        expect(screen.queryByRole("group", { name: `Forget ${PLANS}` })).toBeNull();
        expect(savedFolders()).toEqual(before);
      });

      it("keeps the new folder DM only, as one undo step", async () => {
        await press("Keep them DM only");
        await waitFor(() => expect(forgets()).toHaveLength(1));
        expect(savedFolders()).toEqual({ "03_Entities": "players", [MINOR]: "dm" });
        expect(forgets()[0][0].vault!.forget).toEqual([PLANS]);
        await waitFor(() => expect(screen.queryByText(/hidden folder/)).toBeNull());
        await act(async () => void (await store.undo()));
        expect(savedFolders()).toEqual(before);
      });

      it("gives them to players only when that is pressed", async () => {
        await press("Give them to players");
        await waitFor(() => expect(forgets()).toHaveLength(1));
        expect(savedFolders()).toEqual({ "03_Entities": "players", [MINOR]: "players", [`${MINOR}/deep`]: "players" }); // prettier-ignore
      });

      it("asks again when the vault changed before the answer", async () => {
        api.check.mockImplementation(async () => ({ ...check, ...lost, unsureNotes: 5 }));
        await press("Give them to players");
        expect(await screen.findByText(/5 notes in it would go to players/)).toBeInTheDocument();
        expect(savedFolders()).toEqual(before);
        expect(forgets()).toEqual([]);
      });
    });

    describe("a folder that gets another name while the panel is open", () => {
      const PLOTS = "01_Lore/Plots";
      const vaultHas = (...inside: string[]) =>
        api.vaultFolders.mockImplementation(async () => [
          { name: "01_Lore", noteCount: 2, toRead: 2, inside, all: inside },
        ]);
      beforeEach(async () => {
        store.run("x", setVaultFolders("quessaly", { "01_Lore": "players", [PLOTS]: "dm" }));
        vaultHas(PLOTS);
        open();
        await typeVault();
        vaultHas("01_Lore/Schemes");
        check = { ...check, lostFolders: [PLOTS], unsureFolders: ["01_Lore/Schemes"] };
        await press("Check");
        await screen.findByRole("button", { name: `Forget ${PLOTS}` });
      });
      afterEach(async () => {
        await act(async () => void (await store.saveFirst()));
      });

      it("has a row after Check, and the old name can be forgotten", async () => {
        expect(who("01_Lore/Schemes")).toHaveDisplayValue("DM only for now");
        await press(`Forget ${PLOTS}`);
        await press("Keep them DM only");
        await waitFor(() => expect(api.check).toHaveBeenCalledTimes(4));
        expect(savedFolders()).toEqual({ "01_Lore": "players", "01_Lore/Schemes": "dm" });
        expect(screen.queryByRole("combobox", { name: PLOTS })).toBeNull();
      });

      it("keeps its choice when it has its old name again before Forget", async () => {
        vaultHas(PLOTS);
        check = { ...check, lostFolders: undefined, unsureFolders: undefined };
        await press(`Forget ${PLOTS}`);
        await waitFor(() => expect(api.check).toHaveBeenCalledTimes(2));
        await screen.findByRole("button", { name: "Sync 1 note" });
        expect(screen.queryByRole("button", { name: "Give them to players" })).toBeNull();
        expect(savedFolders()).toEqual({ "01_Lore": "players", [PLOTS]: "dm" });
      });

      it("keeps its choice when the vault is empty for a while", async () => {
        vaultHas(PLOTS);
        api.vaultFolders.mockResolvedValueOnce([]);
        await press(`Forget ${PLOTS}`);
        await screen.findByText(/no folders to read in there/);
        expect(savedFolders()).toHaveProperty([PLOTS], "dm");
        expect(api.check).toHaveBeenCalledTimes(1);
      });
    });

    it("can check again after the vault was empty for a while", async () => {
      open();
      await typeVault();
      api.vaultFolders.mockResolvedValueOnce([]);
      await press("Check");
      expect(await screen.findByText(/no folders to read in there/)).toBeInTheDocument();
      await press("Check");
      await waitFor(() => expect(screen.queryByText(/no folders to read in there/)).toBeNull());
      await act(async () => void (await store.saveFirst()));
    });

    it("says what is missing from the vault, and lets the DM say that this is all of it", async () => {
      const notWhole = { why: "The last check didn't find Plans/Raid.md.", stops: true, canSay: true }; // prettier-ignore
      check = { ...check, notWhole };
      open();
      await typeVault();
      await press("Check");
      expect(await screen.findByText(/didn't find Plans\/Raid\.md.*can't publish/)).toBeInTheDocument(); // prettier-ignore
      check = { ...check, notWhole: undefined };
      await press("This is my whole vault");
      await waitFor(() => expect(api.check).toHaveBeenCalledTimes(2));
      expect(api.check.mock.lastCall![0].vault).toMatchObject({ whole: true });
      await waitFor(() => expect(screen.queryByText(/can't publish/)).toBeNull());
      await act(async () => void (await store.saveFirst()));
    });

    it("names a note that is in no folder, and takes a deleted one calmly", async () => {
      check = {
        ...check,
        looseNotes: ["Inbox.md"],
        notWhole: { why: "Pip isn't in your vault any more.", stops: false, canSay: true, deleted: ["01_Lore/Pip.md"] }, // prettier-ignore
      };
      open();
      await typeVault();
      await press("Check");
      expect(await screen.findByText("1 note is in no folder, so it isn't read: Inbox.md.")).toBeInTheDocument(); // prettier-ignore
      expect(screen.getByText(/Pip isn't in your vault any more/)).not.toHaveTextContent(/publish/);
      expect(screen.queryByRole("alert")).toBeNull();
      await press("Yes, it's gone");
      await waitFor(() => expect(api.check).toHaveBeenCalledTimes(2));
      expect(api.check.mock.lastCall![0].vault).toMatchObject({ whole: true });
      await act(async () => void (await store.saveFirst()));
    });
  });

  it("says how many synced notes are no longer read (R-118)", async () => {
    check.notRead = { folders: ["04_Plans"], count: 5, listed: 0, kept: 0 };
    open();
    await typeVault();
    await press("Check");
    expect(
      await screen.findByText(
        "5 notes in 04_Plans are no longer read. They stay in the atlas, DM only.",
      ),
    ).toBeInTheDocument();
  });

  it("names a note without a line that says a hidden name (R-118)", async () => {
    check.saysHidden = [{ title: "Lantern Road", names: ["Grey Duke"] }];
    open();
    await typeVault();
    await press("Check");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      'Lantern Road says "Grey Duke", which players don\'t get. Change it in Obsidian, or publishing stops.',
    );
  });

  it("warns on the line of a note that says a hidden name (R-118)", async () => {
    check.lines = [line({ visibility: "player", hiddenNames: ["Zorvane Kell"] })];
    open();
    await typeVault();
    await press("Check");
    const box = await screen.findByLabelText(/Pip Sorrel/);
    expect(box.closest("li")).toHaveTextContent(
      /It says "Zorvane Kell"\. You can't publish while that name is hidden from players\. Change the sentence in Obsidian/,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Pip Sorrel says a name that may be hidden from players\. You can't publish while it is/,
    );
    fireEvent.click(box);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts what was DM only until now first, unticked when only a folder above decides (R-118)", async () => {
    const moved = { what: "update", was: "dm", visibility: "player", ticked: false, folderAbove: "01_Lore" } as const; // prettier-ignore
    check.lines = [line({ key: "a", title: "Bel" }), line({ key: "d", title: "Eda", ...moved })];
    open();
    await typeVault();
    await press("Check");
    const eda = await screen.findByLabelText(/Eda/);
    expect(screen.getAllByRole("checkbox")[0]).toBe(eda);
    expect(eda).not.toBeChecked();
    expect(eda.closest("li")).toHaveTextContent(/It was DM only\. Its new folder goes by 01_Lore/);
  });

  it("Tick all leaves a note that was DM only to its own tick (R-118)", async () => {
    const moved = { what: "update", was: "dm", visibility: "player", ticked: false } as const;
    check.lines = [
      line({ key: "a", title: "Bel", ticked: false }),
      line({ key: "b", title: "Cor", ticked: false }),
      line({ key: "c", title: "Dun", ...moved, folderAbove: "01_Lore" }),
      line({ key: "d", title: "Eda", ...moved, leftOut: true }),
      line({ key: "e", title: "Fen", ...moved, ticked: true }),
    ];
    open();
    await typeVault();
    await press("Check");
    await screen.findByLabelText(/Bel/);
    for (let i = 0; i < 2; i++) {
      await press("Tick all");
      for (const t of [/Bel/, /Cor/, /Fen/]) expect(screen.getByLabelText(t)).toBeChecked();
      for (const t of [/Dun/, /Eda/]) expect(screen.getByLabelText(t)).not.toBeChecked();
    }
    fireEvent.click(screen.getByLabelText(/Dun/));
    expect(screen.getByLabelText(/Dun/)).toBeChecked();
  });

  it("says that a name can stop the publish when the DM's own tick hides its note (R-118)", async () => {
    check.lines = [
      line({ key: "a", title: "Grey Duke", what: "update", was: "dm", visibility: "player" }),
      line({ key: "b", title: "Bel" }),
    ];
    open();
    await typeVault();
    await press("Check");
    const duke = await screen.findByLabelText(/Grey Duke/);
    expect(screen.queryByText(/can stop the publish/)).toBeNull();
    fireEvent.click(duke);
    expect(
      screen.getByText(
        "Players won't get Grey Duke. A note for players that says that name can stop the publish.",
      ),
    ).toBeInTheDocument();
  });

  it("says what players get and lose before it is saved, and follows the ticks (R-118)", async () => {
    const lost = { what: "update", was: "player", visibility: "dm", hold: "vault-more-secret" } as const; // prettier-ignore
    check.lines = [
      line({ key: "a", title: "Bel", visibility: "player", mark: "m-a" }),
      line({ key: "b", title: "Cor", visibility: "player" }),
      line({ key: "c", title: "Dun", visibility: "dm" }),
      line({ key: "d", title: "Eda", ...lost, mark: "m-d" }),
      line({ key: "e", title: "Fen", ...lost, stopsPublish: ['The route "Gull Road" stops at it.'] }), // prettier-ignore
    ];
    open();
    await typeVault();
    await press("Check");
    expect(
      await screen.findByText("2 new for players, 2 taken away. 1 for you only."),
    ).toBeInTheDocument();
    expect(screen.getByText(/can't publish until you change what points at: Fen/)).toBeInTheDocument(); // prettier-ignore
    expect(screen.getByText(/route "Gull Road" stops at it/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Eda/));
    fireEvent.click(screen.getByLabelText(/Bel/));
    expect(
      screen.getByText("1 new for players, 1 taken away. 1 for you only."),
    ).toBeInTheDocument();
    expect(screen.getByText(/Players keep 1 note that your vault hides.*: Eda\./)).toBeInTheDocument(); // prettier-ignore
    await waitFor(() => expect(api.remember).toHaveBeenCalledTimes(2));
    expect(api.remember.mock.calls).toEqual([
      ["quessaly", { on: [], off: ["m-d"] }],
      ["quessaly", { on: [], off: ["m-a"] }],
    ]);
    await press("Sync 3 notes");
    await waitFor(() => screen.getByText(/For players: 1 new, 1 taken away\.$/));
  });

  it("shows first what was left out before and players still have (R-118)", async () => {
    check.lines = [
      line({ key: "a", title: "Bel" }),
      line({ key: "d", title: "Eda", what: "update", was: "player", visibility: "dm", hold: "vault-more-secret", ticked: false, leftOut: true }), // prettier-ignore
    ];
    open();
    await typeVault();
    await press("Check");
    expect(await screen.findByText(/^Players still have these/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Eda/).closest("li")).toHaveTextContent(/players still have it/);
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes[0]).toHaveAccessibleName(/Eda/);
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
    // As it was ticked before folders had a choice of their own.
    await screen.findByLabelText("Sketches");
    expect(who("Sketches")).toHaveValue("dm");
    expect(who("03_Entities")).toHaveValue("skip");
    api.undo.mockRejectedValueOnce(
      new ApiError(409, "Can't undo this import: x.md changed since."),
    );
    await press("Undo this sync");
    expect(await screen.findByRole("alert")).toHaveTextContent("changed since");
    status = { canSync: true, last: { ...run, id: "0-a", count: 3 } };
    await press("Undo this sync");
    expect(
      await screen.findByText("Undone. The sync of 1 note is taken back."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo that one too" })).toBeInTheDocument();
  });

  it("brings back what was taken out of a public atlas, once it is private", async () => {
    saved.settings = { vaultPath: "/vault" };
    const removal = { ...run, id: "2-b", kind: "removal" as const, count: 3 };
    status = { canSync: false, last: removal, removed: [removal] };
    open();
    expect(await screen.findByText(/once the atlas is private/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bring back 3 notes" })).toBeNull();
    cleanup();
    status = { canSync: true, last: removal, removed: [removal] };
    open();
    await screen.findByRole("button", { name: "Bring back 3 notes" });
    status = { canSync: true, last: null, removed: [] };
    await press("Bring back 3 notes");
    expect(await screen.findByText(/^3 notes brought back/)).toBeInTheDocument();
    expect(api.undo).toHaveBeenLastCalledWith("2-b", true);
    expect(screen.queryByRole("button", { name: "Bring back 3 notes" })).toBeNull();
  });

  it("takes 'Undone' away after Redo, and the sync that came back is the last again", async () => {
    saved.settings = { vaultPath: "/vault" };
    await store.importNotes("Sync 1 note", { world: "quessaly", drafts: [] }, []);
    status = { canSync: true, last: run };
    open();
    await screen.findByText("Last sync");
    status = {
      canSync: true,
      last: { ...run, id: "0-a", at: "2026-12-22T10:00:00.000Z", count: 3 },
    };
    await press("Undo this sync");
    await screen.findByText("The sync before that");
    await act(async () => void (await store.redo()));
    expect(screen.queryByText(/^Undone/)).toBeNull();
    expect(screen.getByText("Last sync")).toBeInTheDocument();
    expect(screen.getByText(/^1 note, /)).toBeInTheDocument();
    await press("Undo this sync");
    await waitFor(() => expect(api.undo).toHaveBeenLastCalledWith("1-a", true));
    await screen.findByText("Undone. The sync of 1 note is taken back.");
  });

  it("remembers which world the vault goes to", async () => {
    saved.settings = { vaultPath: "/vault", world: "skerrow" };
    open({ world: "" });
    await waitFor(() => expect(screen.getByLabelText("Goes to the world")).toHaveValue("skerrow"));
    await press("Check");
    await screen.findByLabelText(/Pip Sorrel/);
    expect(api.check.mock.calls[0][0].world).toBe("skerrow");
    expect(saved.settings.world).toBe("skerrow");
    cleanup();
    // A world that is gone.
    saved.settings = { vaultPath: "/vault", world: "elsewhere" };
    open({ world: "" });
    await screen.findByText("Choose a world first.");
    expect(screen.getByLabelText("Goes to the world")).toHaveValue("");
    await act(async () => void (await store.saveFirst()));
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
    expect(writes.n).toBe(1);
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

  it("can still undo what was done before the synced notes were removed, without them", async () => {
    const map = () => c.allMaps(ready().set)[0].map;
    const { id, name } = map();
    notes = [{ ...note("pip", "Pip"), synced: true }];
    await store.refresh();
    const pins = map().pins ?? [];
    expect(store.run("Pin", c.addPin(id, "pip", [1, 1]))).toBeNull();
    expect(store.run("Rename", c.updateMap(id, { name: "Renamed" }))).toBeNull();
    api.removeVault.mockImplementation(async () => {
      notes = [];
      return [{ ...run, kind: "removal" }];
    });
    // As the server answers while the atlas is public.
    api.undo.mockRejectedValue(new ApiError(403, "public"));
    expect(await store.removeVaultNotes(new Set(["quessaly/places/pip.md"]))).toBeNull();
    expect(map()).toMatchObject({ name: "Renamed", pins });
    expect(ready()).toMatchObject({ undo: "Rename", notes: [], save: { kind: "saved" } });
    expect(await store.undo()).toBeNull();
    // Its pin would have no note.
    expect(map()).toMatchObject({ name, pins });
  });

  it("leaves the pins alone when the notes can't be removed", async () => {
    notes = [{ ...note("pip", "Pip"), synced: true }];
    await store.refresh();
    const { id } = c.allMaps(ready().set)[0].map;
    expect(store.run("Pin", c.addPin(id, "pip", [1, 1]))).toBeNull();
    api.removeVault.mockRejectedValueOnce(new ApiError(409, "no list"));
    expect(await store.removeVaultNotes(new Set(["quessaly/places/pip.md"]))).toBe("no list");
    expect(c.allMaps(ready().set)[0].map.pins!.at(-1)).toMatchObject({ note: "pip" });
    expect(ready().undo).toBe("Pin");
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

const tree = (over: Partial<Parameters<typeof MapTreePanel>[0]> = {}) =>
  render(
    <MapTreePanel
      set={ready().set}
      here={null}
      verdicts={null}
      unplaced={[note("pip", "Pip")]}
      toUnplaced
      onOpen={() => {}}
      onOpenedByKey={() => {}}
      onNest={() => {}}
      onNewNote={() => undefined}
      onWorld={() => undefined}
      onToOcean={() => {}}
      onPlaceNote={() => {}}
      onClose={() => {}}
      {...over}
    />,
  );

it("the map tree opens at the notes on no map", () => {
  tree();
  expect(screen.getByRole("button", { name: /Pip/ })).toHaveFocus();
});

it("the map tree says how to move a map by keyboard, and makes way for it on Enter (R-131)", () => {
  const [onOpen, onOpenedByKey] = [vi.fn(), vi.fn()];
  tree({ onOpen, onOpenedByKey });
  screen.getByText(/With the keyboard: press Enter on a map, then choose under Where it sits/);
  const row = screen.getByRole("button", { name: "Mirefold" });
  fireEvent.click(row, { detail: 1 });
  expect(onOpen).toHaveBeenCalledWith("mirefold");
  expect(onOpenedByKey).not.toHaveBeenCalled();
  // As a browser clicks for Enter.
  fireEvent.click(row, { detail: 0 });
  expect(onOpenedByKey).toHaveBeenCalledTimes(1);
});

it("a map dropped on itself in the tree is told why nothing happens (R-131)", () => {
  const onNest = vi.fn();
  tree({ onNest });
  const row = screen.getByRole("button", { name: "Mirefold" });
  const dataTransfer = { getData: () => "mirefold", types: [], setData: () => {}, dropEffect: "" };
  fireEvent.drop(row, { dataTransfer });
  expect(onNest).not.toHaveBeenCalled();
  const last = toast.getHistory().at(-1);
  expect(last && "title" in last && last.title).toMatch(/can't go inside itself/);
});
