/** Older saved copies (R-73): look at one, see what it would change, and bring it back. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { readSourcePath, sourceText, type SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { copiesApi, type CopiedFile, type CopiesApi } from "../copiesApi";
import { CommandError } from "../model/commands";
import {
  lineChanges,
  missingPictures,
  replaceFile,
  shownAgain,
  withNoteText,
} from "../model/copies";
import { nothing } from "./noteUi";
import type { EditorStore } from "../store";
import { Group, Hint, Panel, Problem } from "./fields";

const MOST_LINES = 40;
const MOST_NAMES = 8;

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function nameOf(path: string, set: SourceSet, notes: readonly EditorNote[]): string {
  const at = readSourcePath(path);
  if (!at) return notes.find((n) => n.path === path)?.title ?? path;
  if (at.kind === "atlas") return "The ocean and the lists of worlds and campaigns";
  if (at.kind === "world") return `World: ${set.worlds.get(at.id)?.world.name ?? at.id}`;
  return `Campaign: ${set.campaigns.get(at.id)?.name ?? at.id}`;
}

const HOLDS = {
  atlas: "Where maps sit on the ocean goes back too.",
  world: "Every map, pin, area and route of this world goes back to how it was then.",
  campaign: "Its fog, the maps its players found and what they see go back to how they were then.",
};

export function CopiesPanel({
  store,
  set,
  notes,
  api = copiesApi,
  onClose,
}: {
  store: EditorStore;
  set: SourceSet;
  notes: readonly EditorNote[];
  api?: CopiesApi;
  onClose: () => void;
}) {
  const [files, setFiles] = useState<CopiedFile[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ path: string; id: string; at: string } | null>(null);
  const load = useCallback(
    () =>
      api.list().then(
        (f) => {
          setFiles(f);
          setProblem(null);
        },
        (e: Error) => setProblem(e.message),
      ),
    [api],
  );
  useEffect(() => void load(), [load]);

  if (picked) {
    return (
      <OneCopy
        key={`${picked.path} ${picked.id}`}
        {...picked}
        name={nameOf(picked.path, set, notes)}
        store={store}
        set={set}
        notes={notes}
        api={api}
        onBack={() => {
          setPicked(null);
          void load();
        }}
        onClose={onClose}
      />
    );
  }
  return (
    <Panel title="Older saved copies" onClose={onClose}>
      <Hint>
        While you work, the editor keeps the last few versions of each file, some minutes apart, on
        this computer. To go back a few steps, Undo is quicker.
      </Hint>
      {problem && <Problem>{problem}</Problem>}
      {files?.length === 0 && <p>There are none yet. The first comes with your next change.</p>}
      {files?.map((f) => (
        <Group key={f.path} title={nameOf(f.path, set, notes)}>
          <ul className="space-y-1">
            {f.copies.map((c) => (
              <li key={c.id}>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => setPicked({ path: f.path, ...c })}
                >
                  {when(c.at)}
                </Button>
              </li>
            ))}
          </ul>
        </Group>
      ))}
    </Panel>
  );
}

function OneCopy({
  path,
  id,
  at,
  name,
  store,
  set,
  notes,
  api,
  onBack,
  onClose,
}: {
  path: string;
  id: string;
  at: string;
  name: string;
  store: EditorStore;
  set: SourceSet;
  notes: readonly EditorNote[];
  api: CopiesApi;
  onBack: () => void;
  onClose: () => void;
}) {
  const [read, setRead] = useState<{ copy: string; images: string[] | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const file = readSourcePath(path);
  const world = file?.kind === "world" ? file.id : null;
  useEffect(() => {
    let live = true;
    void (async () => {
      const copy = await api.text(path, id);
      // The note's text as it is here now, to compare with.
      const failed = file ? null : await store.openNote(path);
      if (failed) throw new Error(failed);
      const images = world === null ? null : await api.images(world).catch(() => null);
      if (live) setRead({ copy, images });
    })().catch((e: Error) => live && setProblem(e.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `file` follows from the path
  }, [api, store, path, id, world]);

  const state = store.getState();
  const texts = state.status === "ready" ? state.texts : null;
  const synced = !file && !!notes.find((n) => n.path === path)?.synced;
  const look = useMemo(() => {
    if (!read) return null;
    const { copy, images } = read;
    try {
      const next = file
        ? { set: replaceFile(path, copy)(set), notes }
        : { set, notes: withNoteText(notes, path, copy) };
      const value = !file
        ? null
        : file.kind === "atlas"
          ? [set.atlas, next.set.atlas]
          : file.kind === "world"
            ? [set.worlds.get(file.id)!, next.set.worlds.get(file.id)!]
            : [set.campaigns.get(file.id)!, next.set.campaigns.get(file.id)!];
      // Both written the same way, so only what differs shows.
      const [now, then] = value
        ? value.map((v) => sourceText(path, v, null))
        : [texts?.get(path) ?? "", copy];
      return {
        lines: lineChanges(then, now),
        shown: shownAgain({ set, notes }, next),
        lost: world !== null && images ? missingPictures(next.set, world, images) : [],
        why: null,
      };
    } catch (e) {
      if (!(e instanceof CommandError)) throw e;
      return { lines: lineChanges(copy, ""), shown: [], lost: [], why: e.message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [read, set, notes, texts, path, world]);

  const bringBack = () => {
    if (!read) return;
    const label = `Bring back ${name}`;
    const why = file
      ? store.run(label, replaceFile(path, read.copy))
      : store.run(label, nothing, new Map([[path, read.copy]]));
    if (why) return setProblem(why);
    toast(`${name} is back as it was on ${when(at)}. Undo takes that back.`);
    void store.flush().then(onBack);
  };
  const same = !!look && look.why === null && look.lines.copy.length + look.lines.now.length === 0;

  return (
    <Panel title={name} onClose={onClose}>
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft /> All copies
      </Button>
      <p>As it was on {when(at)}.</p>
      {problem && <Problem>{problem}</Problem>}
      {!look && !problem && <Hint>Reading it.</Hint>}
      {look && (
        <>
          {look.why && <Problem>{look.why}</Problem>}
          {same && <p>This is how it is now.</p>}
          {look.shown.length > 0 && (
            <Problem>
              Players would see these again.{" "}
              {look.shown.map((s) => `${s.campaign}: ${fewNames(s.names)}.`).join(" ")}
            </Problem>
          )}
          {look.lost.length > 0 && (
            <Problem>
              It uses pictures that are gone: {look.lost.join(", ")}. Those maps stay empty until
              you give them a picture again.
            </Problem>
          )}
          {synced && (
            <Hint>This note comes from Obsidian. Change it there, or copy the text from here.</Hint>
          )}
          {!same && !look.why && !synced && (
            <>
              {file && <Hint>{HOLDS[file.kind]}</Hint>}
              <Button className="w-full" onClick={bringBack}>
                Bring this copy back
              </Button>
            </>
          )}
          <Lines title="Only in this copy" lines={look.lines.copy} />
          <Lines title="Only in what you have now" lines={look.lines.now} />
        </>
      )}
    </Panel>
  );
}

const fewNames = (names: string[]) =>
  names.length > MOST_NAMES
    ? `${names.slice(0, MOST_NAMES).join(", ")} and ${names.length - MOST_NAMES} more`
    : names.join(", ");

function Lines({ title, lines }: { title: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <Group title={title}>
      <pre
        tabIndex={0}
        aria-label={title}
        className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs"
      >
        {lines.slice(0, MOST_LINES).join("\n")}
      </pre>
      {lines.length > MOST_LINES && <Hint>And {lines.length - MOST_LINES} more lines.</Hint>}
    </Group>
  );
}
