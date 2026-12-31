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
  highestFolders,
  wholeVaultButton,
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
  ImportRunSummary,
  ImportStatus,
  NoteChoice,
} from "@/atlas/sync/importLine";
import { tickMarks } from "@/atlas/sync/lineEffects";
import { loadSettings, saveSettings, type SyncSettings } from "@/atlas/sync/useSyncSettings";
import type { EditorNote } from "../api";
import { importApi, type ImportApi, type VaultFolder } from "../importApi";
import { partsOfWorld } from "../model/hiddenParts";
import { setVaultFolders } from "../model/world";
import type { EditorStore } from "../store";
import { Group, Hint, Panel, Problem, SelectField, TextField } from "./fields";
import { ImportDone, ImportList } from "./ImportList";
import { notesCount, notReadText, saysHiddenText, some, syncSummary } from "./importWords";
import { SkipList } from "./SkipList";
import { foldersToRead, LostFolders, VaultFolderList, type ForgetQuestion } from "./VaultFolders";

/** As the world's file has it. Damaged: no choice at all, so every folder is DM only. */
const asChoices = (saved: unknown): VaultFolders =>
  typeof saved === "object" && saved !== null && !Array.isArray(saved)
    ? (saved as VaultFolders)
    : {};

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** As Windows copies a path: in quotes. */
const cleanPath = (typed: string) => typed.trim().replace(/^"(.*)"$/, "$1");

const OPENING = "Opening your vault";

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
  /** The folder as it is typed, until the field is left. */
  const [typed, setTyped] = useState<string | null>(null);
  /** Check was pressed while the vault still had to be opened. */
  const [checkNext, setCheckNext] = useState(false);
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  /** The folder choices while the atlas is public: they can't be saved with it then. */
  const [draft, setDraft] = useState<VaultFolders | null>(null);
  const [world, setWorld] = useState(startWorld || (worlds.length === 1 ? worlds[0].id : ""));
  /** The list, with the request it answers. */
  const [list, setList] = useState<{ req: ImportRequest; check: ImportCheck } | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<{
    result: ImportResult;
    ids: ReadonlySet<string>;
    /** Those that were new. */
    added: ReadonlySet<string>;
    notTicked: string[];
    forPlayers?: string;
  } | null>(null);
  /** The sync that was just taken back here. */
  const [undone, setUndone] = useState<ImportRunSummary | null>(null);
  /** Every sync taken back here: Redo can bring one back, and then it is the last again. */
  const [takenBack, setTakenBack] = useState<ImportRunSummary[]>([]);
  /** Notes taken out of the public atlas that were just brought back here. */
  const [back, setBack] = useState<ImportRunSummary | null>(null);
  const [question, setQuestion] = useState<ForgetQuestion | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  /** What came of the last press: it is shown and has the keyboard, wherever the panel was. */
  const outcome = useRef<HTMLDivElement>(null);
  const [outcomes, setOutcomes] = useState(0);
  useEffect(() => {
    if (outcomes === 0) return;
    outcome.current?.focus({ preventScroll: true });
    outcome.current?.scrollIntoView?.({ block: "start" });
  }, [outcomes]);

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
  /** The vault folder last asked for: one typed later wins. */
  const asked = useRef("");
  const listFolders = async (path: string, ignore: readonly string[] = []) => {
    const found = (await api.vaultFolders(path, ignore)).filter((f) => !isIgnoredPath(f.name));
    if (asked.current !== path) return found;
    // An empty one keeps the rows, so that Check can look again.
    if (found.length > 0) setFolders(found);
    setEmptyVault(found.length === 0);
    return found;
  };

  const openVault = async (path: string, { ignoreGlobs }: Pick<SyncSettings, "ignoreGlobs">) => {
    asked.current = path;
    setVault(path);
    setFolders([]);
    setEmptyVault(false);
    await listFolders(path, ignoreGlobs);
  };

  useEffect(() => {
    void during(OPENING, async () => {
      const [now, saved] = await Promise.all([api.status(), loadSettings()]);
      setStatus(now);
      setSettings(saved);
      if (saved.world && worlds.some((w) => w.id === saved.world)) setWorld(saved.world);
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
    (n) => !ticks?.length || ticks.includes(n),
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
    setUndone(null);
    setBack(null);
    setQuestion(null);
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
  const look = async (
    said: { forget?: string[]; whole?: boolean; gone?: string[] } = {},
    sees = choices,
  ) => {
    setDone(null);
    setUndone(null);
    setBack(null);
    setQuestion(null);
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
    setOutcomes((n) => n + 1);
    const next = {
      ...settings,
      vaultPath: vault,
      world,
      candidateFolders: foldersToRead(inVault, sees),
    };
    setSettings(next);
    await saveSettings(next);
    return found;
  };
  const check = (said?: { whole?: boolean; gone?: string[] }) =>
    during("Checking", async () => void (await look(said)));
  const pressCheck = () => {
    if (typed === null && busy === null) return void check();
    setCheckNext(true);
    // Leaving the field opens the vault, as always.
    if (typed !== null) (document.activeElement as HTMLElement | null)?.blur();
  };
  // Drawn again since, so it goes by the folders and choices of the vault that was opened.
  useEffect(() => {
    if (!checkNext || busy !== null) return;
    setCheckNext(false);
    if (vault && world && folders.length > 0) void check();
    // Only when the vault is open, or couldn't be.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkNext, busy]);
  const mayCheck =
    world !== "" &&
    (typed === null
      ? vault !== "" && (folders.length > 0 || busy === OPENING)
      : cleanPath(typed) !== "");

  /**
   * The DM says that this hidden folder is really gone. New folders then go by the one they are in,
   * so their notes would go to players: that is asked first, about the vault as it is now, and again
   * when it changed before the answer.
   */
  const forgetFolder = (folder: string, answer?: "dm" | "players") =>
    during("Checking", async () => {
      const asked = question;
      const inVault = await listFolders(vault, settings.ignoreGlobs);
      if (inVault.length === 0) return; // Not there for now: it says nothing of what is gone.
      const { lostFolders = [], unsureFolders = [], unsureNotes = 0 } = await look();
      // It is back under its old name, and keeps its choice.
      if (!lostFolders.includes(folder)) return;
      const now = { folder, unsure: unsureFolders, notes: unsureNotes };
      if (!answer || JSON.stringify(asked) !== JSON.stringify(now)) return setQuestion(now);
      let next = withoutLost(choices, folder, inVault.flatMap((f) => [f.name, ...f.all])); // prettier-ignore
      // Each of them for players, or a note that was moved into one still waits for a tick.
      for (const f of answer === "dm" ? highestFolders(unsureFolders) : unsureFolders) {
        next = withFolderChoice(next, f, answer);
      }
      const failed = saveFolders(`Forget ${folder}`, next);
      if (failed) throw new Error(failed);
      await look({ forget: [folder] }, next);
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
      setDone({
        result,
        ids: new Set(picked.map((l) => l.id)),
        added: new Set(picked.flatMap((l) => (l.what === "new" ? [l.id] : []))),
        notTicked: list.check.lines
          .filter((l) => !ticked.has(l.key) && !l.leftOut)
          .map((l) => l.title || l.key),
        forPlayers: summary.changes,
      });
      setOutcomes((n) => n + 1);
      setStatus((s) => s && { ...s, last: result.run });
    });

  const undo = (run: ImportRunSummary) =>
    during("Undoing", async () => {
      const failed = await store.undoImport(run.id);
      if (failed) throw new Error(failed);
      forget();
      setUndone(run);
      setTakenBack((t) => [...t, run]);
      setOutcomes((n) => n + 1);
      setStatus(await api.status());
    });

  const bringBack = (run: ImportRunSummary) =>
    during("Bringing them back", async () => {
      const failed = await store.undoImport(run.id);
      if (failed) throw new Error(failed);
      forget();
      setBack(run);
      setOutcomes((n) => n + 1);
      setStatus(await api.status());
    });

  const lines = list?.check.lines ?? [];
  const summary = syncSummary(lines, ticked);
  const last = [...(status?.last ? [status.last] : []), ...takenBack]
    .filter((r) => !store.importUndone(r.id))
    .reduce<ImportRunSummary | null>((a, r) => (a && a.at >= r.at ? a : r), null);
  const isUndone = undone !== null && store.importUndone(undone.id);
  const { lostFolders, unsureFolders = [], notWhole, looseNotes } = list?.check ?? {};
  // Ticked parts of these notes whose text the sync changed.
  const lostParts =
    done && state.status === "ready"
      ? partsOfWorld(state.set, state.notes, world, state.hosting === "public")
          .filter((n) => n.lost.length > 0 && done.ids.has(n.note.id))
          .map((n) => n.note.title)
      : [];
  return (
    <Panel title="Sync" onClose={onClose} takesFocus>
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
      {/* Tab goes on from the vault's field while the vault opens. */}
      <fieldset
        disabled={busy !== null && (busy !== OPENING || status === null)}
        className="min-w-0 space-y-4"
      >
        <TextField
          label="Vault folder on this computer"
          value={vault}
          placeholder="C:\Users\you\Documents\My vault"
          onCommit={(v) => {
            const path = cleanPath(v);
            forget();
            if (path)
              void during(OPENING, () => openVault(path, { ignoreGlobs: settings.ignoreGlobs }));
            return true;
          }}
          onTyping={setTyped}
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
            disabled={status === null}
            onChange={chooseFolder}
          />
        )}
        {folders.length > 0 && world && !canSave && (
          <Hint>What you choose here isn't kept while the files of this atlas are public.</Hint>
        )}
        {folders.length > 0 && <SkipList entries={settings.ignoreGlobs ?? []} onChange={skip} />}
        <Button
          type="button"
          disabled={!mayCheck}
          // The field keeps the keyboard until the click is done: what opens then could move this.
          onMouseDown={(e) => e.preventDefault()}
          onClick={pressCheck}
        >
          Check
        </Button>
        {emptyVault && <Hint>There are no folders to read in there. Is it the right place?</Hint>}
        {(folders.length > 0 || typed) && !world && <Hint>Choose a world first.</Hint>}
      </fieldset>
      {busy && (
        <p role="status" className="text-xs text-muted-foreground">
          {busy}…
        </p>
      )}
      {problem && <Problem>{problem}</Problem>}

      <div ref={outcome} tabIndex={-1} className="space-y-3 focus:outline-none">
        {list && lines.length > 0 && (
          <div className="space-y-1">
            <p role="status" className="font-medium">
              {summary.counts}
            </p>
            {summary.kept && <p className="text-xs">{summary.kept}</p>}
            {summary.stops && <Problem>{summary.stops}</Problem>}
            {summary.says && <Problem>{summary.says}</Problem>}
            {summary.hid && <p className="text-xs">{summary.hid}</p>}
          </div>
        )}
        {list?.check.saysHidden && <Problem>{saysHiddenText(list.check.saysHidden)}</Problem>}
        {list && !list.check.otherVault && !list.check.unread && lines.length === 0 && (
          <p role="status">Nothing to do. Your vault and the atlas say the same.</p>
        )}
        {undone && isUndone && (
          <p role="status">Undone. The sync of {notesCount(undone.count)} is taken back.</p>
        )}
        {back && (
          <p role="status">
            {notesCount(back.count)} brought back. For their pins and settings, look in Earlier
            versions.
          </p>
        )}
        {list?.check.otherVault && (
          <Problem>
            None of the notes that came from your vault are in this folder. Is it the right one? If
            your vault moved, choose its new place. Nothing is taken as deleted.
          </Problem>
        )}
        {lostFolders && (
          <LostFolders
            lost={lostFolders}
            unsure={unsureFolders}
            choices={choices}
            question={question}
            disabled={busy !== null}
            onForget={(folder) => void forgetFolder(folder)}
            onAnswer={(sees) => void (question && forgetFolder(question.folder, sees))}
            onCancel={() => setQuestion(null)}
          />
        )}
        {notWhole && (
          <div
            className={`space-y-2 text-xs ${notWhole.stops || !notWhole.deleted ? "rounded border border-primary/50 bg-primary/10 p-2" : ""}`}
          >
            <p className="break-words">
              {notWhole.why}{" "}
              {notWhole.stops
                ? "Until then you can't publish."
                : `Until then ${notWhole.deleted?.length === 1 ? "its name stays" : "their names stay"} hidden from players.`}
            </p>
            {notWhole.canSay && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => void check({ whole: true, gone: notWhole.deleted })}
              >
                {wholeVaultButton(notWhole.deleted)}
              </Button>
            )}
          </div>
        )}
        {list?.check.notRead && (
          <p className="break-words text-xs">{notReadText(list.check.notRead)}</p>
        )}
        {looseNotes && (
          <Hint>
            {notesCount(looseNotes.length)} {looseNotes.length === 1 ? "is" : "are"} in no folder,
            so {looseNotes.length === 1 ? "it isn't" : "they aren't"} read: {some(looseNotes)}.
          </Hint>
        )}
        {list?.check.unread && (
          <Problem>
            Not read, because they are larger than 1 MB or can't be opened:{" "}
            {list.check.unread.join(", ")}. Split a long note in two in Obsidian, then check again.
          </Problem>
        )}
      </div>
      {list && lines.length > 0 && (
        <fieldset disabled={busy !== null} className="min-w-0 space-y-4">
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
          <p className="text-xs">{summary.short}</p>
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
          unplaced={unplaced.filter((n) => done.added.has(n.id))}
          notTicked={done.notTicked}
          forPlayers={done.forPlayers}
          undoLabel="Undo this sync"
          busy={busy !== null}
          onPlace={onPlace}
          onUndo={() => void undo(done.result.run)}
        />
      )}
      {lostParts.length > 0 && (
        <p className="break-words text-xs">
          A hidden part you had ticked in {some(lostParts)} changed. Players don&apos;t get it until
          you tick it again in Hidden parts.
        </p>
      )}
      {!done &&
        !list &&
        status?.removed?.map((run) => (
          <Group key={run.id} title="Removed from the public atlas">
            <p>
              {notesCount(run.count)}, {new Date(run.at).toLocaleString()}
            </p>
            {status.canSync ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => void bringBack(run)}
              >
                Bring back {notesCount(run.count)}
              </Button>
            ) : (
              <Hint>You can bring them back here once the atlas is private.</Hint>
            )}
          </Group>
        ))}
      {!done && !list && last?.kind === "sync" && (
        <Group title={isUndone ? "The sync before that" : "Last sync"}>
          <p>
            {notesCount(last.count)}, {new Date(last.at).toLocaleString()}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null}
            onClick={() => void undo(last)}
          >
            {isUndone ? "Undo that one too" : "Undo this sync"}
          </Button>
        </Group>
      )}
    </Panel>
  );
}
