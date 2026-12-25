/**
 * Earlier versions: the atlas as it was, what differs from now, and bringing
 * the ticked files back as one undo step. The dev server keeps the versions
 * (`scripts/atlas/editor-history/`); what a restore does is `restore.ts`.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Group, Hint, Panel, Problem } from "../panels/fields";
import type { EditorState, EditorStore } from "../store";
import { historyApi, type HistoryApi, type VersionDetail, type VersionSummary } from "./api";
import { bringBack } from "./bringBack";
import { outcomeOf, readVersion, type Line, type Outcome } from "./restore";
import { shownBy, type Shown } from "./shown";
import { WhatDiffers } from "./WhatDiffers";
import { byDay, differsWords, listWords, whenWords } from "./words";

type Ready = Extract<EditorState, { status: "ready" }>;

const HOW: Record<Line["how"], string> = {
  changed: "Changed since",
  deleted: "Deleted since",
  added: "Added since",
};
/** What bringing one back does. */
const DOES: Record<Line["how"], string> = {
  changed: "goes back to how it was",
  deleted: "comes back",
  added: "goes away again",
};

/** The first few, and how many more. */
const fewOf = (what: readonly string[]) =>
  (what.length > 6 ? [...what.slice(0, 5), `${what.length - 5} more`] : what).join("; ");

/** What was done, in one or two sentences. */
function broughtWords({ brings, removes }: Pick<Outcome, "brings" | "removes">): string {
  const back = brings.filter((b) => !removes.includes(b));
  return [
    ...(back.length > 0 ? [`Brought back: ${fewOf(back)}.`] : []),
    ...(removes.length > 0
      ? [
          `Removed: ${fewOf(removes)}. ${removes.length === 1 ? "It was" : "They were"} added after that time.`,
        ]
      : []),
  ].join(" ");
}

interface Done {
  /** The step on the undo list that brought it back. */
  step: object | null;
  text: string;
  /** What the DM still has to know, such as who doesn't see it yet. */
  tell: readonly string[];
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function HistoryPanel({
  store,
  state,
  onClose,
  api = historyApi,
}: {
  store: EditorStore;
  state: Ready;
  onClose: () => void;
  api?: HistoryApi;
}) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  /** With what was on screen when it was read: it is about that. */
  const [loaded, setLoaded] = useState<{ detail: VersionDetail; for: Ready["set"] } | null>(null);
  const detail = loaded?.detail ?? null;
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [copy, setCopy] = useState<string | null>(null);
  // It stands at the top, and the button is at the bottom.
  const told = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) told.current?.scrollIntoView?.({ block: "nearest" });
  }, [done]);

  const saved = state.save.kind === "saved";
  const { set, notes } = state;
  // Again after each save: "now" is what is on disk.
  useEffect(() => {
    if (!saved) return;
    let current = true;
    const read = async () => {
      try {
        const [list, one] = await Promise.all([api.list(), chosen ? api.open(chosen) : null]);
        if (!current) return;
        setVersions(list);
        setLoaded(one && { detail: one, for: set });
      } catch (e) {
        if (current) setProblem(why(e));
      }
    };
    void read();
    return () => {
      current = false;
    };
  }, [api, chosen, saved, set, notes]);

  const during = async (what: string, act: () => Promise<void>) => {
    setBusy(what);
    setProblem(null);
    setDone(null);
    try {
      await act();
    } catch (e) {
      setProblem(why(e));
    } finally {
      setBusy(null);
    }
  };

  const choose = (id: string | null) => {
    setChosen(id);
    setLoaded(null);
    setTicked(new Set());
    setProblem(null);
    setDone(null);
  };

  if (chosen === null) {
    return (
      <Panel title="Earlier versions" onClose={onClose}>
        <Hint>
          While you work, the editor keeps your maps, pins, fog and notes as they were, about every
          ten minutes. Pick a time to see what is different now and to bring things back. To go back
          a few steps, Undo is quicker.
        </Hint>
        {problem && <Problem>{problem}</Problem>}
        {versions === null && !problem && <Hint>Looking for earlier versions...</Hint>}
        {versions?.length === 0 && (
          <Hint>There are none yet. The first one is kept when you next change something.</Hint>
        )}
        {versions && versions.length > 0 && (
          <div role="group" aria-label="Versions" className="space-y-1">
            {byDay(versions, new Date()).map((d, i) => (
              <Day key={d.day} day={d.day} versions={d.versions} open={i === 0} onPick={choose} />
            ))}
          </div>
        )}
        <Group title="Everything in one file">
          <Hint>
            A full copy also holds your pictures and sounds. Make one before a big change, and keep
            it on another disk too. It holds your DM secrets, so don't share it.
          </Hint>
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null}
            onClick={() =>
              void during("Making a full copy. This can take a minute...", async () => {
                setCopy(null);
                setCopy(await api.fullCopy());
              })
            }
          >
            Make a full copy (zip)
          </Button>
          <div role="status" className="break-words text-xs">
            {busy ?? (copy && `Done. Your copy is ${copy}`)}
          </div>
        </Group>
      </Panel>
    );
  }

  // After Undo, or another change, it is no longer about what is on screen.
  const isLast = done !== null && store.nextStep("undo") === done.step;
  const at = versions?.find((v) => v.id === chosen)?.at ?? detail?.at;
  const when = at ? whenWords(new Date(at), new Date()) : "";
  return (
    <Panel title="Earlier versions" onClose={onClose}>
      <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => choose(null)}>
        Back to the list
      </Button>
      <h3 className="font-display text-base">{when}</h3>
      {done && isLast && (
        <div
          ref={told}
          role="status"
          className="space-y-2 rounded border border-primary/50 bg-primary/10 p-2 text-xs"
        >
          <p>{done.text}</p>
          {done.tell.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
      )}
      {problem && <Problem>{problem}</Problem>}
      {!detail && !problem && <Hint>Looking at what is different now...</Hint>}
      {detail && (
        <Differences
          store={store}
          detail={detail}
          state={state}
          ticked={ticked}
          onTicked={(t) => {
            setTicked(t);
            setDone(null);
          }}
          busy={busy}
          ready={saved && loaded?.for === set}
          onBring={(now, out) =>
            during("Bringing it back...", async () => {
              const failed = await bringBack(store, api, now, out, `Bring back ${when}`);
              if (failed) throw new Error(failed);
              setTicked(new Set());
              const s = store.getState();
              setDone({
                step: store.nextStep("undo"),
                text:
                  s.status === "ready" && s.save.kind === "saved"
                    ? `${broughtWords(out)} If this isn't what you wanted, press Undo.`
                    : "It is back here, but not saved yet. See the message at the top of the screen.",
                tell: out.tell,
              });
            })
          }
        />
      )}
    </Panel>
  );
}

/** The versions of one day. Only the newest day starts open. */
function Day({
  day,
  versions,
  open,
  onPick,
}: {
  day: string;
  versions: VersionSummary[];
  open: boolean;
  onPick: (id: string) => void;
}) {
  const [shown, setShown] = useState(open);
  return (
    <div>
      <button
        type="button"
        aria-expanded={shown}
        className="flex w-full items-center gap-1 rounded py-1.5 text-left font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setShown(!shown)}
      >
        <ChevronRight
          className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${shown ? "rotate-90" : ""}`}
          aria-hidden
        />
        <span className="flex-1">{day}</span>
        <span className="pr-2 text-xs font-normal text-muted-foreground">
          {versions.length === 1 ? "1 version" : `${versions.length} versions`}
        </span>
      </button>
      {shown && (
        <ul className="space-y-1 pb-2">
          {versions.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                className="w-full rounded border px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onPick(v.id)}
              >
                <span className="block">{whenWords(new Date(v.at), new Date())}</span>
                <span className="block text-xs text-muted-foreground">
                  {differsWords(v.differs, v.part)}
                </span>
                {v.conflict && (
                  <span className="block break-words text-xs text-muted-foreground">
                    Kept at a conflict: {fewOf(v.conflict)}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Differences({
  store,
  detail,
  state,
  ticked,
  onTicked,
  busy,
  ready,
  onBring,
}: {
  store: EditorStore;
  detail: VersionDetail;
  state: Ready;
  ticked: ReadonlySet<string>;
  onTicked: (t: ReadonlySet<string>) => void;
  busy: string | null;
  /** What is on screen is saved, so `detail` is about it. */
  ready: boolean;
  onBring: (now: Pick<Ready, "set" | "notes">, out: ReturnType<typeof outcomeOf>) => void;
}) {
  const { set, notes } = state;
  const [looking, setLooking] = useState<string | null>(null);
  // Kept together, so a list made for one state is never used on another.
  const seen = useMemo(() => {
    const now = { set, notes };
    return { now, version: readVersion(detail, now) };
  }, [detail, set, notes]);
  // In a big atlas what players see takes a while: the tick shows first.
  const input = useMemo(() => ({ seen, ticked }), [seen, ticked]);
  const settled = useDeferredValue(input);
  const result = useMemo(() => {
    const { now, version } = settled.seen;
    const open = new Set(
      version.lines.filter((l) => !l.blocked && settled.ticked.has(l.path)).map((l) => l.path),
    );
    if (open.size === 0) return null;
    const out = outcomeOf(now, version, open);
    const fits = !out.problem && out.needs.length === 0;
    return { out, shown: fits ? shownBy(now, out) : null };
  }, [settled]);

  const { lines } = seen.version;
  if (lines.length === 0) return <Hint>Nothing is different now.</Hint>;
  const free = lines.filter((l) => !l.blocked);
  const count = free.filter((l) => ticked.has(l.path)).length;
  const tick = (paths: readonly string[], on: boolean) => {
    const next = new Set(ticked);
    for (const p of paths) {
      if (on) next.add(p);
      else next.delete(p);
    }
    onTicked(next);
  };
  const row = (l: Line) => (
    <li key={l.path} className="space-y-1">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
          disabled={l.blocked !== null || busy !== null}
          checked={l.blocked === null && ticked.has(l.path)}
          onChange={(e) => tick([l.path], e.target.checked)}
        />
        <span className="min-w-0 break-words">
          {l.label}
          <span className="block text-xs text-muted-foreground">
            {HOW[l.how]}
            {l.blocked ? `. ${l.blocked}` : `: it ${DOES[l.how]}`}
          </span>
        </span>
      </label>
      <div className="space-y-2 pl-6">
        <button
          type="button"
          aria-expanded={looking === l.path}
          aria-label={`What differs in ${l.label}`}
          className="rounded text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setLooking(looking === l.path ? null : l.path)}
        >
          {looking === l.path ? "Hide what differs" : "See what differs"}
        </button>
        {looking === l.path && (
          <WhatDiffers
            store={store}
            state={state}
            then={seen.version}
            file={detail.files.find((f) => f.path === l.path)!}
          />
        )}
      </div>
    </li>
  );
  const group = (title: string, of: Line[]) =>
    of.length > 0 && (
      <Group title={title}>
        <ul className="space-y-2">{of.map(row)}</ul>
      </Group>
    );
  const nothing = result?.out.brings.length === 0;
  const needed = result?.out.needs ?? [];
  const labelOf = (path: string) => `"${lines.find((l) => l.path === path)?.label ?? path}"`;

  return (
    <>
      {detail.campaigns && (
        <Hint>
          Of this moment only the files below are kept. What isn't in the list may have been
          different then too.
        </Hint>
      )}
      <Hint>
        Tick what you want back. Each thing you tick becomes the way it was then, so what you
        changed in it since is replaced. Everything else stays as it is now.
      </Hint>
      {free.length > 1 && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy !== null}
          onClick={() =>
            tick(
              free.map((l) => l.path),
              count < free.length,
            )
          }
        >
          {count < free.length ? "Tick everything" : "Untick everything"}
        </Button>
      )}
      {group(
        "Maps and campaigns",
        lines.filter((l) => l.kind !== "note"),
      )}
      {group(
        "Notes",
        lines.filter((l) => l.kind === "note"),
      )}
      {result?.out.problem && <Problem>{result.out.problem}</Problem>}
      {!result?.out.problem && needed.length > 0 && (
        <div className="space-y-2">
          <Problem>This only works together with {listWords(needed.map(labelOf))}.</Problem>
          <Button variant="outline" size="sm" onClick={() => tick(needed, true)}>
            {needed.length === 1 ? "Tick that too" : "Tick those too"}
          </Button>
        </div>
      )}
      {result?.shown && (
        <>
          {result.out.also.length > 0 ? (
            <div
              role="group"
              aria-label="What won't come back like this"
              className="space-y-2 rounded border border-primary/50 bg-primary/10 p-2 text-xs"
            >
              {result.out.tell.map((t) => (
                <p key={t}>{t}</p>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="h-auto min-h-8 w-full whitespace-normal text-left"
                disabled={busy !== null}
                onClick={() => tick(result.out.also, true)}
              >
                Also tick {listWords(result.out.also.map(labelOf))}
              </Button>
            </div>
          ) : (
            result.out.tell.map((t) => <Hint key={t}>{t}</Hint>)
          )}
          {nothing ? (
            <p role="status" className="text-xs">
              Nothing would change like this, so there is nothing to bring back.
            </p>
          ) : (
            <PlayersSee shown={result.shown} />
          )}
        </>
      )}
      <Button
        className="w-full"
        disabled={busy !== null || !ready || !result?.shown || nothing || settled !== input}
        onClick={() => result && onBring(settled.seen.now, result.out)}
      >
        Bring back what is ticked
      </Button>
      <Hint>
        {busy ?? "You can undo this. The atlas as it is now is also kept as an earlier version."}
      </Hint>
    </>
  );
}

function PlayersSee({ shown }: { shown: readonly Shown[] }) {
  if (shown.length === 0) return <Hint>Players see nothing new because of this.</Hint>;
  return (
    <div
      role="group"
      aria-label="What players see"
      className="space-y-2 rounded border border-primary/50 bg-primary/10 p-2 text-xs"
    >
      <p className="font-semibold">This changes what players see once you publish.</p>
      {shown.map((s) => (
        <div key={s.campaign} className="space-y-1 break-words">
          {s.fresh.length > 0 && (
            <p>
              Players of {s.name} will also see: {s.fresh.join(", ")}.
            </p>
          )}
          {s.older.length > 0 && (
            <p>
              Players of {s.name} will see these as they were then: {s.older.join(", ")}.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
