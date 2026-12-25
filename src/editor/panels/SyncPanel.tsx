/**
 * Sync (ADR-0006, flow g; R-65): the vault, the world, Check, the list to
 * tick, Sync, and Undo. The rules are the server's (`editor-routes/import*`).
 * The vault path is kept in `.local-atlas/`, on this computer only.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { isIgnoredPath } from "@/atlas/import/inferType";
import {
  firstFolderChoices,
  withoutLost,
  withFolderChoice,
  type FolderSees,
  type VaultFolders,
} from "@/atlas/import/vaultFolders";
import type {
  ImportCheck,
  ImportLine,
  ImportRequest,
  ImportResult,
  ImportStatus,
  NoteChoice,
} from "@/atlas/sync/importLine";
import { tickMarks } from "@/atlas/sync/lineEffects";
import { loadSettings, saveSettings, type SyncSettings } from "@/atlas/sync/useSyncSettings";
import type { EditorNote } from "../api";
import { importApi, type ImportApi, type VaultFolder } from "../importApi";
import { setVaultFolders } from "../model/world";
import type { EditorStore } from "../store";
import { Group, Hint, Panel, Problem, SelectField, TextField } from "./fields";
import { ImportDone, ImportList } from "./ImportList";
import { notesCount, syncSummary } from "./importWords";
import { SkipList } from "./SkipList";
import { foldersToRead, VaultFolderList } from "./VaultFolders";

/** Read the first time: the vault's own folders for the world (docs/GOALS.md). */
const USUAL = ["01_lore", "02_regions", "03_entities", "04_factions"];

/** As the world's file has it. Damaged: no choice at all, so every folder is DM only. */
const asChoices = (saved: unknown): VaultFolders =>
  typeof saved === "object" && saved !== null && !Array.isArray(saved)
    ? (saved as VaultFolders)
    : {};

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SyncPanel({
  store,
  worlds,
  world: startWorld,
  unplaced,
  onPlace,
  onClose,
  api = importApi,
}: {
  store: EditorStore;
  worlds: readonly { id: string; name: string }[];
  /** The world on screen, or "" for none. */
  world: string;
  unplaced: readonly EditorNote[];
  /** Open the notes on no map. */
  onPlace: () => void;
  onClose: () => void;
  api?: ImportApi;
}) {
  const [settings, setSettings] = useState<SyncSettings>({});
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [vault, setVault] = useState("");
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  /** The folder choices while the atlas is public: they can't be saved with it then. */
  const [draft, setDraft] = useState<VaultFolders | null>(null);
  const [world, setWorld] = useState(startWorld || (worlds.length === 1 ? worlds[0].id : ""));
  /** The list, with the request it answers. */
  const [list, setList] = useState<{ req: ImportRequest; check: ImportCheck } | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<{ result: ImportResult; ids: ReadonlySet<string> } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const during = async (what: string, act: () => Promise<void>) => {
    setBusy(what);
    setProblem(null);
    try {
      await act();
    } catch (e) {
      setProblem(why(e));
    } finally {
      setBusy(null);
    }
  };

  const [emptyVault, setEmptyVault] = useState(false);
  const listFolders = async (path: string, ignore: readonly string[] = []) => {
    const found = (await api.vaultFolders(path, ignore)).filter((f) => !isIgnoredPath(f.name));
    // An empty one keeps the rows, so that Check can look again.
    if (found.length > 0) setFolders(found);
    setEmptyVault(found.length === 0);
    return found;
  };

  const openVault = async (path: string, { ignoreGlobs }: Pick<SyncSettings, "ignoreGlobs">) => {
    setVault(path);
    setFolders([]);
    setEmptyVault(false);
    await listFolders(path, ignoreGlobs);
  };

  useEffect(() => {
    void during("Opening your vault", async () => {
      const [now, saved] = await Promise.all([api.status(), loadSettings()]);
      setStatus(now);
      setSettings(saved);
      if (saved.vaultPath) await openVault(saved.vaultPath, saved);
    });
    // Once, when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const state = useSyncExternalStore(store.subscribe, store.getState);
  const saved = state.status === "ready" ? state.set.worlds.get(world)?.vaultFolders : undefined;
  const canSave = status?.canSync === true;
  // Until the first choice is saved, as Sync did before there was one.
  const { candidateFolders: ticks } = settings;
  const first = firstFolderChoices(
    folders.map((f) => f.name),
    (n) => (ticks?.length ? ticks.includes(n) : USUAL.includes(n.toLowerCase())),
    status?.syncedFolders?.[world],
  );
  const choices = (canSave ? null : draft) ?? (saved === undefined ? first : asChoices(saved));

  /** Says why it couldn't be saved, or null. */
  const saveFolders = (label: string, next: VaultFolders) => {
    if (canSave) return store.run(label, setVaultFolders(world, next));
    // The names of the vault's folders would be public with the rest.
    setDraft(next);
    return null;
  };
  const chooseFolder = (folder: string, sees: FolderSees | null) => {
    forget();
    setProblem(saveFolders(`Who gets ${folder}`, withFolderChoice(choices, folder, sees)));
  };

  /** One after the other, so that the last tick counts. */
  const remembering = useRef(Promise.resolve());
  const tick = (next: ReadonlySet<string>) => {
    const marks = tickMarks(lines, ticked, next);
    setTicked(next);
    if (marks.on.length + marks.off.length === 0) return;
    remembering.current = remembering.current
      .then(() => api.remember(world, marks))
      .catch((e: unknown) => setProblem(`What you unticked isn't remembered. ${why(e)}`));
  };

  const forget = () => {
    setList(null);
    setDone(null);
    setProblem(null);
  };

  const skip = (ignoreGlobs: string[]) => {
    forget();
    const next = { ...settings, ignoreGlobs };
    setSettings(next);
    void during("Saving", async () => {
      await Promise.all([saveSettings(next), listFolders(vault, ignoreGlobs)]);
    });
  };

  /**
   * Ask again with what the DM chose for one note. What was ticked stays
   * ticked, and so is a note that this choice lets in.
   */
  const choose = (key: string, patch: NoteChoice) =>
    during("Checking", async () => {
      if (!list) return;
      const of = list.req.choices ?? {};
      const req = { ...list.req, choices: { ...of, [key]: { ...of[key], ...patch } } };
      const found = await api.check(req);
      setList({ req, check: found });
      const could = new Set(list.check.lines.filter((l) => l.canTick).map((l) => l.key));
      const letIn = (l: ImportLine) => l.key === key && l.ticked && !could.has(key);
      setTicked(
        (t) =>
          new Set(
            found.lines.filter((l) => l.canTick && (t.has(l.key) || letIn(l))).map((l) => l.key),
          ),
      );
    });

  /** `said`: what the DM pressed a button for. The server keeps it, so it is asked once. */
  const check = (said: { forget?: string[]; whole?: boolean } = {}, sees = choices) =>
    during("Checking", async () => {
      setDone(null);
      setList(null);
      if (canSave) {
        const failed =
          saved === undefined ? saveFolders("Who gets your vault's folders", choices) : null;
        if (failed) throw new Error(failed);
        // The server reads the choices, and a note's own, from the files.
        await store.saveFirst();
      }
      await remembering.current;
      // A folder may have got another name since the panel opened.
      const inVault = await listFolders(vault, settings.ignoreGlobs);
      const req: ImportRequest = {
        world,
        vault: {
          root: vault,
          // The choices say what is read. All of it, so that a folder that is gone is noticed.
          folders: [],
          ignore: settings.ignoreGlobs ?? [],
          ...(!canSave && { sees }),
        },
      };
      const found = await api.check({ ...req, vault: { ...req.vault!, ...said } });
      setList({ req, check: found });
      setTicked(new Set(found.lines.filter((l) => l.ticked).map((l) => l.key)));
      const next = {
        ...settings,
        vaultPath: vault,
        candidateFolders: foldersToRead(inVault, sees),
      };
      setSettings(next);
      await saveSettings(next);
    });

  /** The DM looked: this hidden folder is really gone. */
  const forgetFolder = (folder: string) =>
    during("Checking", async () => {
      // As it is now: one that is back under its old name keeps its choice.
      const inVault = await listFolders(vault, settings.ignoreGlobs);
      if (inVault.length === 0) return; // Not there for now: it says nothing of what is gone.
      const next = withoutLost(choices, folder, inVault.flatMap((f) => [f.name, ...f.all])); // prettier-ignore
      const changed = Object.keys(next).length < Object.keys(choices).length;
      const failed = changed ? saveFolders(`Forget ${folder}`, next) : null;
      if (failed) throw new Error(failed);
      await check({ forget: [folder] }, next);
    });

  const sync = () =>
    during("Syncing", async () => {
      if (!list) return;
      const picked = list.check.lines.filter((l) => ticked.has(l.key));
      const result = await store.importNotes(
        `Sync ${notesCount(picked.length)}`,
        list.req,
        picked.map(({ key, stamp }) => ({ key, stamp })),
      );
      setList(null);
      setDone({ result, ids: new Set(picked.map((l) => l.id)) });
      setStatus((s) => s && { ...s, last: result.run });
    });

  const undo = (id: string) =>
    during("Undoing", async () => {
      const failed = await store.undoImport(id);
      if (failed) throw new Error(failed);
      forget();
      setStatus(await api.status());
    });

  const lines = list?.check.lines ?? [];
  const summary = syncSummary(lines, ticked);
  const last = status?.last;
  return (
    <Panel title="Sync" onClose={onClose}>
      {status?.canSync === false && (
        <div className="space-y-2 rounded border border-primary/50 bg-primary/10 p-2 text-xs">
          <p>
            Sync is off for now. The files of this atlas are public on the internet, and your
            vault's notes would be too. You can still check what a sync would do.
          </p>
          <p>
            To turn it on, the atlas has to be made private. Ask whoever set it up: the steps are in
            docs/PRIVATE-HOSTING.md, in the project folder.
          </p>
        </div>
      )}
      <fieldset disabled={busy !== null} className="space-y-4">
        <TextField
          label="Vault folder on this computer"
          value={vault}
          placeholder="C:\Users\you\Documents\My vault"
          onCommit={(v) => {
            const path = v.trim().replace(/^"(.*)"$/, "$1");
            forget();
            if (path)
              void during("Opening your vault", () =>
                openVault(path, { ignoreGlobs: settings.ignoreGlobs }),
              );
            return true;
          }}
        />
        <SelectField
          label="Goes to the world"
          value={world}
          options={[
            ...(world ? [] : [{ value: "", label: "Choose a world" }]),
            ...worlds.map((w) => ({ value: w.id, label: w.name })),
          ]}
          onChange={(w) => {
            forget();
            setDraft(null);
            setWorld(w);
          }}
        />
        {folders.length > 0 && world && (
          <VaultFolderList
            folders={folders}
            choices={choices}
            unsure={list?.check.unsureFolders}
            lostHiding={list?.check.lostFolders}
            disabled={status === null}
            onChange={chooseFolder}
            onForget={(folder) => void forgetFolder(folder)}
          />
        )}
        {folders.length > 0 && world && !canSave && (
          <Hint>What you choose here isn't kept while the files of this atlas are public.</Hint>
        )}
        {folders.length > 0 && <SkipList entries={settings.ignoreGlobs ?? []} onChange={skip} />}
        <Button
          type="button"
          disabled={!vault || !world || folders.length === 0}
          onClick={() => void check()}
        >
          Check
        </Button>
        {emptyVault && <Hint>There are no folders to read in there. Is it the right place?</Hint>}
        {folders.length > 0 && !world && <Hint>Choose a world first.</Hint>}
      </fieldset>
      {busy && (
        <p role="status" className="text-xs text-muted-foreground">
          {busy}…
        </p>
      )}
      {problem && <Problem>{problem}</Problem>}

      {list?.check.otherVault && (
        <Problem>
          None of the notes that came from your vault are in this folder. Is it the right one? If
          your vault moved, choose its new place. Nothing is taken as deleted.
        </Problem>
      )}
      {list?.check.notWhole && (
        <div className="space-y-2 rounded border border-primary/50 bg-primary/10 p-2 text-xs">
          <p className="break-words">
            {list.check.notWhole.why}{" "}
            {list.check.notWhole.stops
              ? "Until then you can't publish."
              : "Until then their names stay hidden from players."}
          </p>
          {list.check.notWhole.canSay && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={() => void check({ whole: true })}
            >
              This is my whole vault
            </Button>
          )}
        </div>
      )}
      {list?.check.unread && (
        <Problem>
          Not read, because they are larger than 1 MB or can't be opened:{" "}
          {list.check.unread.join(", ")}. Split a long note in two in Obsidian, then check again.
        </Problem>
      )}
      {list && !list.check.otherVault && !list.check.unread && lines.length === 0 && (
        <p role="status">Nothing to do. Your vault and the atlas say the same.</p>
      )}
      {list && lines.length > 0 && (
        <fieldset disabled={busy !== null} className="space-y-4">
          <ImportList
            lines={lines}
            kind="sync"
            ticked={ticked}
            onTicked={tick}
            choices={{
              of: list.req.choices ?? {},
              folders: list.check.folders,
              onChange: (key, patch) => void choose(key, patch),
            }}
          />
          {list.check.unchanged > 0 && (
            <Hint>
              {notesCount(list.check.unchanged)} skipped: nothing changed since last time.
            </Hint>
          )}
          <div role="status" className="space-y-1">
            <p className="font-medium">{summary.counts}</p>
            {summary.kept && <p className="text-xs">{summary.kept}</p>}
          </div>
          {summary.stops && <Problem>{summary.stops}</Problem>}
          <Button
            type="button"
            disabled={ticked.size === 0 || status?.canSync !== true}
            onClick={() => void sync()}
          >
            Sync {notesCount(ticked.size)}
          </Button>
          {status?.canSync === false && <Hint>Off while the atlas is public.</Hint>}
        </fieldset>
      )}
      {done && store.importUndone(done.result.run.id) && <p role="status">Undone.</p>}
      {done && !store.importUndone(done.result.run.id) && (
        <ImportDone
          result={done.result}
          unplaced={unplaced.filter((n) => done.ids.has(n.id))}
          undoLabel="Undo this sync"
          busy={busy !== null}
          onPlace={onPlace}
          onUndo={() => void undo(done.result.run.id)}
        />
      )}
      {!done && !list && last?.kind === "sync" && !store.importUndone(last.id) && (
        <Group title="Last sync">
          <p>
            {notesCount(last.count)}, {new Date(last.at).toLocaleString()}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null}
            onClick={() => void undo(last.id)}
          >
            Undo it
          </Button>
        </Group>
      )}
    </Panel>
  );
}
