/**
 * Paste notes (R-65): text pasted, or .md files dropped, as notes. New ones
 * are DM only until the DM says otherwise. The server's Check says what each
 * would become, by the same rules as Sync.
 */
import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { stripDmBlocks } from "@/atlas/content/dmMarkup";
import { KNOWN_ENTITY_TYPES } from "@/atlas/content/entityCategory";
import type {
  ImportCheck,
  ImportLine,
  ImportRequest,
  ImportResult,
  NoteDraft,
} from "@/atlas/sync/importLine";
import type { EditorNote } from "../api";
import { importApi, type ImportApi } from "../importApi";
import type { EditorStore } from "../store";
import { Field, Group, Hint, Panel, Problem, SelectField, TextField } from "./fields";
import { ImportDone } from "./ImportList";
import { lineReasons, notesCount, whoText } from "./importWords";

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A name for pasted text that has none of its own: its first heading or line,
 * outside the DM-only parts, since the name ends up in what players get.
 */
function firstLine(text: string): string {
  const body = text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const line =
    stripDmBlocks(body)
      .text.split(/\r?\n/)
      .find((l) => l.trim()) ?? "";
  return line
    .replace(/^#+\s*/, "")
    .replace(/[*_`[\]]/g, "")
    .trim()
    .slice(0, 60);
}

/** What a tick on a held note says yes to: this reason, for this atlas note. */
const approvalOf = (l: ImportLine) => JSON.stringify([l.key, l.id, l.hold]);

export function PasteNotesPanel({
  store,
  worlds,
  world: startWorld,
  isPublic,
  unplaced,
  onPlace,
  onClose,
  api = importApi,
}: {
  store: EditorStore;
  worlds: readonly { id: string; name: string }[];
  world: string;
  isPublic: boolean;
  unplaced: readonly EditorNote[];
  onPlace: () => void;
  onClose: () => void;
  api?: ImportApi;
}) {
  const [world, setWorld] = useState(startWorld || (worlds.length === 1 ? worlds[0].id : ""));
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState<NoteDraft[]>([]);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [approved, setApproved] = useState<ReadonlySet<string>>(new Set());
  /** The last answer to Check, with what it was asked. */
  const [checked, setChecked] = useState<{ req: ImportRequest; check: ImportCheck } | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [done, setDone] = useState<{ result: ImportResult; ids: ReadonlySet<string> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [checkProblem, setCheckProblem] = useState<string | null>(null);
  /** Goes up to ask again when the atlas changed under the list. */
  const [round, setRound] = useState(0);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const nextKey = useRef(1);

  // Every change asks again: the list always says what Import would do now.
  useEffect(() => {
    setCheckProblem(null);
    if (!world || drafts.length === 0) return;
    let current = true;
    const req: ImportRequest = { world, drafts };
    api.check(req).then(
      (check) => {
        if (!current) return;
        setChecked({ req, check });
        setFolders(check.folders);
      },
      (e: unknown) => current && setCheckProblem(why(e)),
    );
    return () => {
      current = false;
    };
  }, [api, world, drafts, round]);
  const isFresh = checked?.req.world === world && checked.req.drafts === drafts;

  const add = (more: { filename: string; text: string; title?: string }[]) => {
    setDone(null);
    setDrafts((d) => [...d, ...more.map((m) => ({ ...m, key: `note-${nextKey.current++}` }))]);
  };
  const addText = () => {
    add([{ filename: `${firstLine(text) || "Note"}.md`, text }]);
    setText("");
  };
  const addFiles = async (files: File[]) => {
    const notes = files.filter((f) => /\.(md|markdown)$/i.test(f.name));
    const left = files.length - notes.length;
    setProblem(left > 0 ? "Only .md files can be notes. The others were left out." : null);
    try {
      const read = notes.map(async (f) => ({ filename: f.name, text: await f.text() }));
      add(await Promise.all(read));
    } catch {
      setProblem("One of those files couldn't be read.");
    }
  };
  const change = (key: string, patch: Partial<NoteDraft>) =>
    setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const lineOf = (key: string) => checked?.check.lines.find((l) => l.key === key);
  const isTicked = (key: string) => {
    const line = lineOf(key);
    if (!line?.canTick) return false;
    return line.hold ? approved.has(approvalOf(line)) : !unticked.has(key);
  };
  const tick = (line: ImportLine, on: boolean) => {
    const put = (s: ReadonlySet<string>, key: string, has: boolean) => {
      const next = new Set(s);
      if (has) next.add(key);
      else next.delete(key);
      return next;
    };
    setUnticked((s) => put(s, line.key, !on));
    setApproved((s) => put(s, approvalOf(line), on));
  };

  const picked = drafts.filter((d) => isTicked(d.key));
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(why(e));
    } finally {
      setBusy(false);
      setRound((r) => r + 1);
    }
  };
  const save = () =>
    act(async () => {
      if (!checked || !isFresh) return;
      const lines = checked.check.lines.filter((l) => isTicked(l.key));
      const result = await store.importNotes(
        `Import ${notesCount(lines.length)}`,
        checked.req,
        lines.map(({ key, stamp }) => ({ key, stamp })),
      );
      const keys = new Set(lines.map((l) => l.key));
      setDrafts((all) => all.filter((d) => !keys.has(d.key)));
      setDone({ result, ids: new Set(lines.map((l) => l.id)) });
    });

  return (
    <Panel title="Paste notes" onClose={onClose}>
      {isPublic && (
        <p className="rounded border border-primary/50 bg-primary/10 p-2 text-xs">
          The files of this atlas are public on the internet, DM only notes too. Import only what
          anyone may read.
        </p>
      )}
      <fieldset disabled={busy} className="space-y-4">
        <SelectField
          label="Goes to the world"
          value={world}
          options={[
            ...(world ? [] : [{ value: "", label: "Choose a world" }]),
            ...worlds.map((w) => ({ value: w.id, label: w.name })),
          ]}
          onChange={setWorld}
        />
        <Field label="Paste a note's text">
          {(id) => (
            <textarea
              id={id}
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-full rounded-md border border-input bg-background p-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          )}
        </Field>
        <Button type="button" size="sm" disabled={!text.trim()} onClick={addText}>
          Add this text
        </Button>
        <button
          type="button"
          onClick={() => picker.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void addFiles([...e.dataTransfer.files]);
          }}
          className={`flex min-h-20 w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed p-3 text-muted-foreground hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${over ? "border-primary bg-primary/10" : ""}`}
        >
          <FileText className="h-5 w-5" aria-hidden />
          Drop .md files here, or choose them
        </button>
        <input
          ref={picker}
          type="file"
          accept=".md,.markdown"
          multiple
          hidden
          aria-label="Note files"
          onChange={(e) => {
            void addFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </fieldset>
      {(problem ?? checkProblem) && <Problem>{problem ?? checkProblem}</Problem>}
      {drafts.length > 0 && !world && <Hint>Choose a world first.</Hint>}

      {drafts.length > 0 && (
        <fieldset disabled={busy} className="space-y-5">
          {drafts.map((d) => {
            const line = lineOf(d.key);
            const title = d.title ?? line?.title ?? d.filename.replace(/\.(md|markdown)$/i, "");
            const isNew = line?.what !== "update";
            const folder = line?.path.split("/")[1] ?? d.folder ?? "";
            return (
              <Group key={d.key} title={title || d.filename}>
                <TextField
                  label="Title"
                  value={title}
                  onCommit={(v) => {
                    if (!v.trim()) return false;
                    change(d.key, { title: v.trim() });
                    return true;
                  }}
                />
                <SelectField
                  label="Type"
                  value={d.type ?? line?.type ?? ""}
                  options={typeOptions(d.type ?? line?.type)}
                  onChange={(type) => change(d.key, { type })}
                />
                {isNew ? (
                  <>
                    <SelectField
                      label="Who sees it"
                      value={d.visibility ?? line?.visibility ?? "dm"}
                      options={visibilityOptions(d.visibility ?? line?.visibility)}
                      onChange={(visibility) => change(d.key, { visibility })}
                    />
                    <SelectField
                      label="Folder"
                      value={folder}
                      options={[...new Set([...folders, ...(folder ? [folder] : [])])].map((f) => ({
                        value: f,
                        label: f,
                      }))}
                      onChange={(f) => change(d.key, { folder: f })}
                    />
                  </>
                ) : (
                  line && <Hint>The atlas has this note. Who sees it: {whoText(line)}.</Hint>
                )}
                {line && lineReasons(line, "paste").map((r) => <Hint key={r}>{r}</Hint>)}
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-primary"
                      aria-label={`Import ${title}`}
                      checked={isTicked(d.key)}
                      disabled={!line?.canTick}
                      onChange={(e) => line && tick(line, e.target.checked)}
                    />
                    Import it
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${title} from the list`}
                    onClick={() => setDrafts((all) => all.filter((x) => x.key !== d.key))}
                  >
                    Remove
                  </Button>
                </div>
              </Group>
            );
          })}
          <Button
            type="button"
            disabled={!isFresh || picked.length === 0}
            onClick={() => void save()}
          >
            Import {notesCount(picked.length)}
          </Button>
        </fieldset>
      )}
      {done && store.importUndone(done.result.run.id) && <p role="status">Undone.</p>}
      {done && !store.importUndone(done.result.run.id) && (
        <ImportDone
          result={done.result}
          unplaced={unplaced.filter((n) => done.ids.has(n.id))}
          undoLabel="Undo this import"
          busy={busy}
          onPlace={onPlace}
          onUndo={() =>
            void act(async () => {
              const failed = await store.undoImport(done.result.run.id);
              if (failed) throw new Error(failed);
              setDone(null);
            })
          }
        />
      )}
    </Panel>
  );
}

const typeOptions = (now: string | undefined) =>
  [...new Set([...(now ? [now] : []), "lore", ...KNOWN_ENTITY_TYPES])]
    .sort()
    .map((t) => ({ value: t, label: t.replace(/_/g, " ") }));

const visibilityOptions = (now: string | undefined) => [
  { value: "dm", label: "DM only" },
  { value: "player", label: "Players" },
  { value: "rumor", label: "Players, as a rumour" },
  ...(now === "hidden" ? [{ value: "hidden", label: "DM only (hidden)" }] : []),
];
