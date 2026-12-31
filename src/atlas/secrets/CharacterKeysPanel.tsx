import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Key, Copy, Check, Trash2, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { saveAtlasPatchToLocalFs, hashContent, ConflictError } from "@/atlas/save/localFsSave";
import { copyToClipboard } from "@/lib/clipboard";
import {
  characterKeysPath,
  parseCharacterKeys,
  rebaseCharacterKeys,
  serializeCharacterKeys,
  type CharacterKeyEntry,
  type CharacterKeysRebase,
} from "./characterKeysFile";

// Ticket 39 consolidates source-file reads (canonClient.read); move this onto it then.
/** The file's text, or null when it doesn't exist yet. Throws, with a reason fit for the DM, when it can't be read. */
async function readKeysFile(keysPath: string): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(`/__atlas/read?path=${encodeURIComponent(keysPath)}`);
  } catch {
    throw new Error("the dev server couldn't be reached");
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  const body = (await res.json()) as { contents?: unknown };
  if (typeof body.contents !== "string")
    throw new Error("the server's answer had no file contents");
  return body.contents;
}

/** What the panel tells the DM after a save conflict. */
type ConflictNotice =
  | { kind: "merged"; deleted: boolean; rebase: CharacterKeysRebase }
  | { kind: "unreadable"; reason: string };

/**
 * - `load-failed`: the file couldn't be read; the list is hidden and Save is
 *   off, so an empty list can never be written over it.
 * - `unsupported`: entries that aren't a name and a key (nested maps, lists,
 *   no key); saving would drop them, so Save is off. Can follow a conflict.
 * - `conflict`: a save was refused and the DM's rows were merged onto the
 *   file as it is now; Save is on and overwrites what the notice lists.
 */
type Status =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "load-failed"; reason: string }
  | { kind: "unsupported"; names: string[]; conflict: ConflictNotice | null }
  | { kind: "conflict"; notice: ConflictNotice };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Where the panel reads and writes the file: the editor's own route. */
export interface CharacterKeysIo {
  /** The file's text, or null when it doesn't exist yet. */
  read(): Promise<string | null>;
  /** Throws `ConflictError` when the file isn't the one `baseHash` names. */
  write(text: string, baseHash: string | null): Promise<void>;
}

/** The old save route. It goes with that route (R-70, step 2). */
const localFsIo = (keysPath: string): CharacterKeysIo => ({
  read: () => readKeysFile(keysPath),
  write: async (content, baseHash) => {
    await saveAtlasPatchToLocalFs([{ path: keysPath, content, kind: "world-yaml", baseHash }]);
  },
});

/** Rows that aren't saved, with the file they were changed from. */
export interface UnsavedKeys {
  rows: CharacterKeyEntry[];
  from: CharacterKeyEntry[];
}

interface Props {
  /** The content folder as the save endpoint names it (`content`). */
  contentRoot: string;
  world: string;
  /** Has to be the same object from render to render. */
  io?: CharacterKeysIo;
  /** Left unsaved when the panel closed before: they are put back in. */
  unsaved?: UnsavedKeys;
  /** Each change to what isn't saved; null when all of it is. Has to be the same function. */
  onUnsaved?: (left: UnsavedKeys | null) => void;
}

export function CharacterKeysPanel({ contentRoot, world, io, unsaved, onUnsaved }: Props) {
  const keysPath = characterKeysPath(contentRoot, world);
  const file = useMemo(() => io ?? localFsIo(keysPath), [io, keysPath]);
  const [rows, setRows] = useState<CharacterKeyEntry[]>([]);
  const [baseHash, setBaseHash] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Why Save keys did nothing: a name is missing, or there twice. */
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  /** The row whose name gets the keyboard next. */
  const [toName, setToName] = useState<{ row: number } | null>(null);
  useEffect(() => {
    if (toName) list.current?.querySelectorAll("input")[toName.row]?.focus();
  }, [toName]);
  // The file as last read or saved: the base a conflict merges against.
  const diskRef = useRef<CharacterKeyEntry[]>([]);

  // The rows a read of the file must not lose, with the file they were changed
  // from: those left from before, then those on screen (Retry).
  const mineRef = useRef(unsaved);
  const fileRef = useRef(file);

  const load = useCallback(async () => {
    const show = (now: CharacterKeyEntry[]) => {
      const mine = mineRef.current;
      const rows = mine ? rebaseCharacterKeys(mine.from, mine.rows, now).rows : now;
      diskRef.current = now;
      mineRef.current = { rows, from: now };
      setRows(rows);
    };
    // Another world's rows are not for this file.
    if (fileRef.current !== file) mineRef.current = undefined;
    fileRef.current = file;
    setStatus({ kind: "loading" });
    try {
      const text = await file.read();
      if (text === null) {
        show([]);
        setBaseHash(null);
        setStatus({ kind: "ready" });
        return;
      }
      const parsed = parseCharacterKeys(text);
      if (!parsed.ok) {
        setStatus({ kind: "load-failed", reason: parsed.error });
        return;
      }
      const hash = await hashContent(text);
      show(parsed.entries);
      setBaseHash(hash);
      setStatus(
        parsed.unsupported.length > 0
          ? { kind: "unsupported", names: parsed.unsupported, conflict: null }
          : { kind: "ready" },
      );
    } catch (e) {
      setStatus({ kind: "load-failed", reason: errorText(e) });
    }
  }, [file]);

  useEffect(() => {
    void load();
  }, [load]);

  const read = status.kind !== "loading" && status.kind !== "load-failed";
  useEffect(() => {
    if (!read || saving) return;
    const from = diskRef.current;
    mineRef.current = { rows, from };
    const same = serializeCharacterKeys(rows) === serializeCharacterKeys(from);
    onUnsaved?.(same ? null : { rows, from });
  }, [read, saving, rows, onUnsaved]);

  const generate = (): string =>
    Array.from(crypto.getRandomValues(new Uint8Array(10)))
      .map((b) => b.toString(36))
      .join("");

  const persist = async (next: CharacterKeyEntry[]) => {
    // The file can't hold a row without a name, or two with one: its key would never work.
    // Capitals make no other name.
    const names = next.map((r) => r.name.trim());
    const plain = names.map((n) => n.toLocaleLowerCase());
    const wrong = plain.findIndex((n, i) => !n || plain.indexOf(n) !== i);
    if (wrong >= 0) {
      setNameProblem(
        names[wrong]
          ? `Two characters are called ${names[wrong]}. Give each a name of its own, then press Save keys.`
          : "Give every character a name, then press Save keys.",
      );
      setToName({ row: wrong });
      return;
    }
    setNameProblem(null);
    const content = serializeCharacterKeys(next);
    setSaving(true);
    try {
      await file.write(content, baseHash);
      const h = await hashContent(content);
      setBaseHash(h);
      const saved = parseCharacterKeys(content);
      diskRef.current = saved.ok ? saved.entries : [];
      setStatus({ kind: "ready" });
      toast.success("Character keys saved");
    } catch (e) {
      if (e instanceof ConflictError) {
        await recoverFromConflict(next, e.reason === "missing-base");
        return;
      }
      toast.error(`Save failed: ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  };

  // The file changed on disk under the DM's rows. Re-read it, keep what the
  // DM changed, take the rest from disk, adopt the new baseHash and say what
  // moved, so the next Save goes through.
  const recoverFromConflict = async (mine: CharacterKeyEntry[], deleted: boolean) => {
    const unreadable = (reason: string) =>
      setStatus({ kind: "conflict", notice: { kind: "unreadable", reason } });
    let text: string | null;
    try {
      text = await file.read();
    } catch (e) {
      unreadable(errorText(e));
      return;
    }
    const parsed = text === null ? null : parseCharacterKeys(text);
    if (parsed && !parsed.ok) {
      unreadable(parsed.error);
      return;
    }
    const theirs = parsed ? parsed.entries : [];
    const rebase = rebaseCharacterKeys(diskRef.current, mine, theirs);
    setRows(rebase.rows);
    setBaseHash(text === null ? null : await hashContent(text));
    diskRef.current = theirs;
    const notice: ConflictNotice = { kind: "merged", deleted: deleted || text === null, rebase };
    const names = parsed ? parsed.unsupported : [];
    setStatus(
      names.length > 0
        ? { kind: "unsupported", names, conflict: notice }
        : { kind: "conflict", notice },
    );
  };

  const addRow = () => {
    setRows((r) => [...r, { name: "", key: generate() }]);
    setToName({ row: rows.length });
  };

  const updateName = (i: number, name: string) =>
    setRows((r) => r.map((row, idx) => (idx === i ? { ...row, name } : row)));

  const regenerateKey = (i: number) =>
    setRows((r) => r.map((row, idx) => (idx === i ? { ...row, key: generate() } : row)));

  const removeRow = (i: number) => setRows((r) => r.filter((_, idx) => idx !== i));

  const copyKey = (i: number) => {
    void copyToClipboard(rows[i].key).then((ok) => {
      if (!ok) {
        toast.error("Could not copy key");
        return;
      }
      setCopiedIdx(i);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopiedIdx(null), 2000);
    });
  };

  if (status.kind === "loading") {
    return <div className="p-4 text-xs text-muted-foreground">Loading…</div>;
  }

  const conflict =
    status.kind === "conflict"
      ? status.notice
      : status.kind === "unsupported"
        ? status.conflict
        : null;
  const saveBlocked = status.kind === "load-failed" || status.kind === "unsupported";

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-border space-y-1">
        <div className="text-xs font-medium flex items-center gap-1.5">
          <Key className="h-3.5 w-3.5" /> Character Keys
        </div>
        <div className="text-xs text-muted-foreground">
          Each player gets one key for their character. Send it to them alone, in a private message.
          If they lose it, it is still here.
        </div>
      </div>

      {status.kind === "load-failed" && (
        <RetryAlert onRetry={() => void load()}>
          Couldn't load the character keys ({status.reason}). Saving is off, so an empty list can't
          overwrite the file.
        </RetryAlert>
      )}

      {conflict && <ConflictBanner notice={conflict} />}

      {status.kind === "unsupported" && (
        <RetryAlert onRetry={() => void load()}>
          Not every entry in character-keys.yaml is a name and a key: {status.names.join(", ")}.
          Saving is off so they aren't lost. Fix them in the file by hand, then Retry.
        </RetryAlert>
      )}

      {status.kind !== "load-failed" && (
        <div ref={list} className="flex-1 overflow-auto p-3 space-y-3">
          {rows.length === 0 && (
            <div className="text-xs text-muted-foreground py-2">
              No characters yet. Add one below.
            </div>
          )}
          {rows.map((row, i) => (
            <div key={i} className="space-y-1">
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={row.name}
                  onChange={(e) => updateName(i, e.target.value)}
                  placeholder="Character name"
                  className="flex-1 h-7 text-xs border border-border rounded bg-background px-2 focus:outline-none focus:ring-1 focus:ring-primary"
                  aria-label="Character name"
                />
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  className="h-7 px-1.5 rounded border border-border hover:bg-destructive/20 text-muted-foreground hover:text-destructive flex items-center"
                  title="Remove this character"
                  aria-label="Remove character"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
              <div className="flex items-center gap-1">
                <code
                  className="flex-1 text-[10px] font-mono bg-muted px-2 py-1 rounded truncate select-all cursor-text"
                  title={row.key}
                >
                  {row.key}
                </code>
                <button
                  type="button"
                  onClick={() => copyKey(i)}
                  className="h-6 px-1.5 rounded border border-border hover:bg-accent flex items-center gap-1 text-[10px]"
                  title="Copy key to clipboard"
                  aria-label="Copy key"
                >
                  {copiedIdx === i ? (
                    <Check className="h-3 w-3 text-green-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => regenerateKey(i)}
                  className="h-6 px-1.5 rounded border border-border hover:bg-accent flex items-center gap-1 text-[10px] text-muted-foreground"
                  title="Make a new key. The old one stops working, so tell the player the new one."
                  aria-label="Regenerate key"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addRow}
            className="w-full h-7 text-xs border border-dashed border-border rounded hover:bg-accent flex items-center justify-center gap-1 text-muted-foreground"
          >
            <Plus className="h-3.5 w-3.5" /> Add character
          </button>
        </div>
      )}

      <div className="p-3 border-t border-border space-y-2">
        {nameProblem && (
          <p role="alert" className="rounded border border-amber-500/60 p-2 text-xs">
            {nameProblem}
          </p>
        )}
        <button
          type="button"
          disabled={saving || saveBlocked}
          onClick={() => void persist(rows)}
          className="w-full h-7 text-xs bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? "Saving…" : "Save keys"}
        </button>
      </div>
    </div>
  );
}

function RetryAlert({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <div role="alert" className="m-3 rounded border border-amber-500/60 p-2 space-y-2 text-xs">
      <p>{children}</p>
      <button type="button" className="h-7 px-2 text-xs rounded border" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

const listed = (label: string, names: string[]) =>
  names.length > 0 ? (
    <p>
      {label}: {names.join(", ")}.
    </p>
  ) : null;

function ConflictBanner({ notice }: { notice: ConflictNotice }) {
  if (notice.kind === "unreadable") {
    return (
      <div role="alert" className="m-3 rounded border border-amber-500/60 p-2 space-y-1 text-xs">
        <p>
          character-keys.yaml changed on disk after you opened it, so Save was refused, and it can't
          be read now ({notice.reason}). Your edits are still here; Save again to retry.
        </p>
      </div>
    );
  }
  const { rebase, deleted } = notice;
  const nothingMoved = rebase.added.length + rebase.removed.length + rebase.changed.length === 0;
  return (
    <div role="alert" className="m-3 rounded border border-amber-500/60 p-2 space-y-1 text-xs">
      <p>
        {deleted
          ? "character-keys.yaml was deleted or moved on disk after you opened it, so Save was refused."
          : "character-keys.yaml changed on disk after you opened it, so Save was refused."}{" "}
        Your edits are still here, merged with the file as it is now.
      </p>
      {listed("Added outside the editor", rebase.added)}
      {listed("Removed outside the editor", rebase.removed)}
      {listed("Changed outside the editor", rebase.changed)}
      {nothingMoved && <p>No character changed outside the editor, only the file's layout.</p>}
      {rebase.overwritten.length > 0 && (
        <p>
          Saving again overwrites the outside changes to {rebase.overwritten.join(", ")} with yours.
        </p>
      )}
    </div>
  );
}
