/** The hidden parts of notes, each with a tick for who may read it (R-118): in a note, and of a whole world. */
import { useId, useMemo, useState } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PartFor } from "@/atlas/content/hiddenParts";
import type { EditorNote } from "../api";
import {
  cantGive,
  DOUBT,
  forgetChoices,
  forgetNotesOf,
  givePart,
  goneNotes,
  ONLY_PRIVATE,
  partsOfNote,
  partsOfWorld,
  type NoteParts,
  type PartRow,
} from "../model/hiddenParts";
import { useCharacters } from "../useCharacters";
import { useHiddenNames } from "../useHiddenNames";
import { refuse } from "../shell/say";
import { Group, Hint, Panel, Problem, SelectField, selectOf } from "./fields";
import { sees, type NoteActions, type NoteView } from "./noteUi";

const PAGE = 50;
/** In a note: more than these are behind a button. */
const FEW = 8;
const LONG = 400;

const EVERYONE = "everyone";
const valueOf = (to: PartFor | null) =>
  to === null || to === EVERYONE ? EVERYONE : `for ${to.for}`;
const toOf = (value: string): PartFor =>
  value === EVERYONE ? EVERYONE : { for: value.slice("for ".length) };

type Give = (row: PartRow, to: PartFor | null) => void;

function useGive(
  view: NoteView,
  run: NoteActions["run"],
  characters: readonly string[] | null,
): (note: EditorNote) => Give {
  return (note) =>
    ({ part }, to) => {
      const why =
        to === null || to === EVERYONE ? null : cantGive(to.for, view.isPublic, characters);
      if (why) return refuse(why);
      run(
        to === null ? "Hide a part of a note" : "Show a hidden part to players",
        givePart(note, part, to, view.isPublic),
      );
    };
}

/** The parts of one note, in its own panel. */
export function HiddenPartsOfNote({
  note,
  view,
  actions,
  characters,
}: {
  note: EditorNote;
  view: NoteView;
  actions: Pick<NoteActions, "run" | "keys">;
  characters: readonly string[] | null;
}) {
  const [all, setAll] = useState(false);
  const give = useGive(view, actions.run, characters);
  const mine = partsOfNote(view.set, note, view.isPublic);
  const says = useHiddenNames(
    view,
    mine.rows.some((r) => r.to !== null),
  );
  const { rows, lost } = mine;
  if (rows.length === 0 && lost.length === 0) return null;
  return (
    <Group title="Hidden parts">
      <Hint>Players don&apos;t get what is between %% marks, unless you tick it here.</Hint>
      <NoPlayers note={note} view={view} />
      <Lost {...mine} run={actions.run} />
      <Rows
        rows={all ? rows : rows.slice(0, FEW)}
        characters={characters}
        isPublic={view.isPublic}
        says={(text) => says(note, text)}
        onGive={give(note)}
      />
      {rows.length > FEW && (
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </Button>
      )}
      {rows.length > 0 && (
        <OneCharacter
          isPublic={view.isPublic}
          characters={characters}
          onKeys={() => actions.keys(note.world, note.path)}
        />
      )}
    </Group>
  );
}

type Show = "all" | "shown" | "hidden" | "changed";

/** Every part of a world. */
export function HiddenPartsPanel({
  view,
  world,
  actions,
  onWorld,
  onKeys,
  onClose,
}: {
  view: NoteView;
  world: string;
  actions: Pick<NoteActions, "run" | "edit">;
  onWorld: (world: string) => void;
  onKeys: () => void;
  onClose: () => void;
}) {
  const { set, notes, isPublic } = view;
  const characters = useCharacters(world);
  const give = useGive(view, actions.run, characters);
  const says = useHiddenNames(view, true);
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [shown, setShown] = useState(PAGE);
  // What is ticked in "Hidden" stays there until the filter changes: the keyboard is on it.
  const [judged, setJudged] = useState(set);
  const all = useMemo(
    () => partsOfWorld(set, notes, world, isPublic),
    [set, notes, world, isPublic],
  );
  const then = useMemo(
    () => partsOfWorld(judged, notes, world, isPublic),
    [judged, notes, world, isPublic],
  );
  const filter = (change: () => void) => {
    change();
    setJudged(set);
    setShown(PAGE);
  };

  const words = query.trim().toLowerCase();
  const wasGiven = new Map(then.map((n) => [n.note.path, n.rows.map((r) => r.choice !== null)]));
  const found = all
    .filter((n) => only === "" || n.note.id === only)
    .map((n): NoteParts => {
      const inTitle = n.note.title.toLowerCase().includes(words);
      const given = wasGiven.get(n.note.path);
      return {
        ...n,
        lost: show === "all" || show === "changed" ? n.lost : [],
        rows: n.rows.filter(
          (r, i) =>
            (inTitle || r.part.text.toLowerCase().includes(words)) &&
            (show === "all" ||
              (show === "changed" ? n.lost.length > 0 : !!given?.[i] === (show === "shown"))),
        ),
      };
    })
    .filter((n) => n.rows.length > 0 || (n.lost.length > 0 && words === ""));
  const count = found.reduce((sum, n) => sum + n.rows.length, 0);
  const total = all.reduce((sum, n) => sum + n.rows.length, 0);
  const given = all.reduce((sum, n) => sum + n.rows.filter((r) => r.choice !== null).length, 0);
  const gone = goneNotes(set, notes, world);
  const changed = all.filter((n) => n.lost.length > 0).length;

  let room = shown;
  const page = found.flatMap((n) => {
    if (room <= 0) return [];
    const rows = n.rows.slice(0, room);
    room -= Math.max(1, rows.length);
    return [{ ...n, rows }];
  });

  return (
    <Panel title="Hidden parts" onClose={onClose} takesFocus>
      <Hint>
        Everything between %% marks in your notes. Players don&apos;t get a part unless you tick it.
        Your vault stays as it is. If the text of a part changes, its tick goes off.
      </Hint>
      <div className="space-y-2">
        {set.atlas.worlds.length > 1 && (
          <SelectField
            label="World"
            value={world}
            options={set.atlas.worlds.map((id) => ({
              value: id,
              label: set.worlds.get(id)?.world.name ?? id,
            }))}
            onChange={(id) =>
              filter(() => {
                setOnly("");
                onWorld(id);
              })
            }
          />
        )}
        <Input
          className="h-9"
          type="search"
          aria-label="Find a hidden part"
          placeholder="Find a hidden part"
          value={query}
          onChange={(e) => filter(() => setQuery(e.target.value))}
        />
        <div className="grid grid-cols-1 gap-2 min-[900px]:grid-cols-2">
          <SelectField
            label="Note"
            value={only}
            options={[
              { value: "", label: "All notes" },
              ...all.map((n) => ({
                value: n.note.id,
                label: `${n.note.title} (${n.rows.length})`,
              })),
            ]}
            onChange={(id) => filter(() => setOnly(id))}
          />
          <SelectField
            label="Show"
            value={show}
            options={[
              { value: "all", label: "All parts" },
              { value: "shown", label: "Ticked" },
              { value: "hidden", label: "Not ticked" },
              { value: "changed", label: "Notes with a changed part" },
            ]}
            onChange={(v) => filter(() => setShow(v as Show))}
          />
        </div>
        <p role="status" className="text-xs text-muted-foreground">
          {total === 0
            ? "No note has a hidden part."
            : count === total
              ? `${total} ${total === 1 ? "part" : "parts"}, ${given} ticked`
              : `${count} of ${total} ${total === 1 ? "part" : "parts"}`}
        </p>
        {changed > 0 && show !== "changed" && (
          <p className="flex flex-wrap items-center gap-2 text-xs">
            A part you had ticked changed in {changed === 1 ? "1 note" : `${changed} notes`}.
            <Button size="sm" variant="outline" onClick={() => filter(() => setShow("changed"))}>
              Show {changed === 1 ? "it" : "them"}
            </Button>
          </p>
        )}
        <OneCharacter isPublic={isPublic} characters={characters} onKeys={onKeys} />
      </div>
      {gone.length > 0 && (
        <div className="space-y-2 rounded border border-primary/50 bg-primary/10 p-2 text-xs">
          <p className="break-words">
            You ticked parts of{" "}
            {gone.length === 1 ? "a note that is" : `${gone.length} notes that are`} not here any
            more: {gone.join(", ")}. Players don&apos;t get them.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => actions.run("Forget hidden parts", forgetNotesOf(world, gone))}
          >
            Forget {gone.length === 1 ? "it" : "them"}
          </Button>
        </div>
      )}
      {page.map((n) => (
        <section key={n.note.path} aria-label={n.note.title} className="space-y-2">
          <h3>
            <button
              type="button"
              className="break-words text-left font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => actions.edit(n.note.path)}
            >
              {n.note.title}
            </button>
          </h3>
          <NoPlayers note={n.note} view={view} />
          <Lost {...n} run={actions.run} />
          <Rows
            rows={n.rows}
            characters={characters}
            isPublic={isPublic}
            says={(text) => says(n.note, text)}
            onGive={give(n.note)}
          />
        </section>
      ))}
      {total > 0 && found.length === 0 && <Hint>No hidden part matches.</Hint>}
      {count > shown && (
        <Button
          size="sm"
          variant="outline"
          className="w-full"
          onClick={() => setShown(shown + PAGE)}
        >
          Show more ({count - shown} left)
        </Button>
      )}
    </Panel>
  );
}

function NoPlayers({ note, view }: { note: EditorNote; view: NoteView }) {
  if (view.set.atlas.campaigns.some((c) => sees(view, c, note.id))) return null;
  return <Hint>No players get this note, so they don&apos;t get its parts either.</Hint>;
}

function Lost({ note, lost, run }: NoteParts & { run: NoteActions["run"] }) {
  if (lost.length === 0) return null;
  const one = lost.length === 1;
  return (
    <div className="space-y-2 rounded border border-primary/50 bg-primary/10 p-2 text-xs">
      <p>
        {one ? "A part" : `${lost.length} parts`} you had ticked here changed or{" "}
        {one ? "is" : "are"} gone, so {one ? "that tick is" : "those ticks are"} off. Tick the new
        text if players may read it.
      </p>
      <Button
        size="sm"
        variant="outline"
        aria-label={`Forget the old ${one ? "tick" : "ticks"} of ${note.title}`}
        onClick={() => run("Forget hidden parts", forgetChoices(note.world, note.id, lost))}
      >
        Forget the old {one ? "tick" : "ticks"}
      </Button>
    </div>
  );
}

function OneCharacter({
  isPublic,
  characters,
  onKeys,
}: {
  isPublic: boolean;
  characters: readonly string[] | null;
  onKeys: () => void;
}) {
  if (isPublic) return <Hint>{ONLY_PRIVATE}</Hint>;
  if (characters === null || characters.length > 0) return null;
  return (
    <div className="space-y-1">
      <Hint>
        To give a part to one character, first make a key for that player. No character has one yet.
      </Hint>
      <Button size="sm" variant="ghost" className="px-2" onClick={onKeys}>
        <KeyRound /> Player keys
      </Button>
    </div>
  );
}

function Rows({
  rows,
  characters,
  isPublic,
  says,
  onGive,
}: {
  rows: readonly PartRow[];
  characters: readonly string[] | null;
  isPublic: boolean;
  /** The hidden names in a text that the note's players would read. */
  says: (text: string) => string[];
  onGive: Give;
}) {
  // Two parts may have the same text, and those in the properties have no fingerprint.
  const times = new Map<string, number>();
  return (
    <ul className="space-y-2">
      {rows.map((row) => {
        const n = times.get(row.part.print) ?? 0;
        times.set(row.part.print, n + 1);
        return (
          <li key={`${row.part.print} ${n}`}>
            <Row
              row={row}
              characters={characters}
              isPublic={isPublic}
              hiddenNames={row.to === EVERYONE ? says(row.part.text) : []}
              onGive={onGive}
            />
          </li>
        );
      })}
    </ul>
  );
}

function Row({
  row,
  characters,
  isPublic,
  hiddenNames,
  onGive,
}: {
  row: PartRow;
  characters: readonly string[] | null;
  isPublic: boolean;
  /** Names of something hidden in it, while everyone gets it. */
  hiddenNames: readonly string[];
  onGive: Give;
}) {
  const { part, choice, to } = row;
  const id = useId();
  const [open, setOpen] = useState(false);
  /** Chosen before the tick is on, so nobody else gets it in between. */
  const [next, setNext] = useState(EVERYONE);
  const text = part.text.trim();
  const isLong = text.length > LONG;
  const who = choice === null || choice === EVERYONE ? null : choice.for;
  const value = choice === null ? next : valueOf(choice);
  const known = isPublic ? [] : (characters ?? []);
  const names = who !== null && !known.includes(who) ? [who, ...known] : known;
  const wrong =
    choice === null
      ? null
      : part.doubt
        ? `Players don't get it. ${DOUBT[part.doubt]}`
        : who !== null && (isPublic || characters !== null)
          ? cantGive(who, isPublic, characters)
          : null;
  return (
    <div className="space-y-2 rounded-md border p-2">
      <p id={`${id}-text`} className="whitespace-pre-wrap break-words text-sm">
        {isLong && !open ? `${text.slice(0, LONG).trimEnd()}…` : text}
      </p>
      {isLong && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show all of it"}
        </Button>
      )}
      {part.doubt && choice === null ? (
        <Hint>Can&apos;t be shown. {DOUBT[part.doubt]}</Hint>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className="flex min-h-8 items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={choice !== null}
              aria-describedby={`${id}-text`}
              onChange={(e) => {
                if (!e.target.checked) setNext(value);
                onGive(row, e.target.checked ? toOf(value) : null);
              }}
            />
            Players see this
          </label>
          <select
            aria-label="Who sees it"
            aria-describedby={`${id}-text`}
            className={selectOf("w-44 max-w-full")}
            value={value}
            onChange={(e) =>
              choice === null ? setNext(e.target.value) : onGive(row, toOf(e.target.value))
            }
          >
            <option value={EVERYONE}>Everyone</option>
            {names.map((n) => (
              <option key={n} value={`for ${n}`}>
                Only {n}
              </option>
            ))}
            {names.length === 0 && (
              <option disabled>
                One character ({isPublic ? "not while the atlas is public" : "no player keys yet"})
              </option>
            )}
          </select>
        </div>
      )}
      {wrong && (
        <Problem>{wrong.startsWith("Players") ? wrong : `Nobody gets it. ${wrong}`}</Problem>
      )}
      {hiddenNames.length > 0 && (
        <Problem>
          This says {hiddenNames.map((n) => `"${n}"`).join(", ")}, which players don&apos;t get. You
          can&apos;t publish while it is ticked. Take the tick off, or change the text.
        </Problem>
      )}
      {to !== null && to !== EVERYONE && !wrong && (
        <Hint>
          {to.for} opens it with their player key. The others don't see that there is anything.
        </Hint>
      )}
    </div>
  );
}
