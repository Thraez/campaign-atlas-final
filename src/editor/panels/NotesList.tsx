/** Every note of the atlas in one list (R-72), and the notes that are filed wrong. */
import { useMemo, useState } from "react";
import { EyeOff, FilePlus2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CATEGORIES, categoryForType, type CategoryId } from "@/atlas/content/entityCategory";
import type { EditorNote } from "../api";
import {
  ALL_NOTES,
  countKinds,
  listNotes,
  misfiledNotes,
  noteDate,
  notesOnMaps,
  NOTES_SHOWN,
  type Misfiled,
  type NoteFilter,
} from "../model/noteList";
import { CheckField, Hint, SelectField } from "./fields";
import { sees, typeName, type NoteActions, type NoteView } from "./noteUi";

export function NotesList({
  view,
  actions,
  filter,
  onFilter,
  onOpen,
  onNew,
}: {
  view: NoteView;
  actions: Pick<NoteActions, "patch">;
  filter: NoteFilter;
  onFilter: (f: NoteFilter) => void;
  onOpen: (note: EditorNote) => void;
  /** Gets what was typed in the search box. */
  onNew: (title: string) => void;
}) {
  const { set, notes } = view;
  const onMap = useMemo(() => notesOnMaps(set), [set]);
  const count = useMemo(() => countKinds(notes), [notes]);
  const found = useMemo(
    () => listNotes(set, notes, filter, onMap, typeName),
    [set, notes, filter, onMap],
  );
  const change = (f: Partial<NoteFilter>) => onFilter({ ...filter, shown: NOTES_SHOWN, ...f });
  return (
    <>
      <div className="space-y-2">
        <Input
          className="h-9"
          aria-label="Find a note"
          placeholder="Find a note"
          value={filter.query}
          onChange={(e) => change({ query: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-2">
          <SelectField
            label="Kind"
            value={filter.kind}
            options={[
              { value: "all", label: `All (${notes.length})` },
              ...CATEGORIES.map((c) => ({ value: c.id, label: `${c.label} (${count[c.id]})` })),
            ]}
            onChange={(kind) => change({ kind: kind as CategoryId | "all" })}
          />
          <SelectField
            label="Order"
            value={filter.sort}
            options={[
              { value: "name", label: "By name" },
              { value: "date", label: "Newest first" },
            ]}
            onChange={(sort) => change({ sort: sort as NoteFilter["sort"] })}
          />
        </div>
        <CheckField
          label="Only notes on no map"
          checked={filter.unplaced}
          onChange={(unplaced) => change({ unplaced })}
        />
        <Button
          size="sm"
          variant="secondary"
          className="w-full"
          onClick={() => onNew(found.length === 0 ? filter.query.trim() : "")}
        >
          <FilePlus2 /> New note
        </Button>
      </div>
      <FiledWrong notes={notes} patch={actions.patch} />
      <ul aria-label="Notes" className="space-y-1">
        {found.slice(0, filter.shown).map((n) => {
          const date = filter.sort === "date" ? noteDate(set, n)?.label : undefined;
          return (
            <li key={n.path}>
              <button
                type="button"
                onClick={() => onOpen(n)}
                className="block w-full rounded px-2 py-1.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="block truncate">{n.title}</span>{" "}
                <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                  <span>{typeName(n.type)}</span>{" "}
                  {onMap.has(n.id) ? (
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3 w-3" aria-hidden /> On a map
                    </span>
                  ) : (
                    <span>Not placed</span>
                  )}{" "}
                  {!set.atlas.campaigns.some((c) => sees(view, c, n.id)) && (
                    <span className="flex items-center gap-1">
                      <EyeOff className="h-3 w-3" aria-hidden /> No players see it
                    </span>
                  )}{" "}
                  {filter.sort === "date" && <span>{date ?? "No date"}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {found.length === 0 && (
        <div className="space-y-2">
          <Hint>No note matches.</Hint>
          {(filter.query || filter.kind !== "all" || filter.unplaced) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onFilter({ ...ALL_NOTES, sort: filter.sort })}
            >
              Show all notes
            </Button>
          )}
        </div>
      )}
      {found.length > filter.shown && (
        <Button
          size="sm"
          variant="outline"
          className="w-full"
          onClick={() => change({ shown: filter.shown + NOTES_SHOWN })}
        >
          Show more ({found.length - filter.shown} left)
        </Button>
      )}
    </>
  );
}

const FEW = 3;
const kindOf = (type: string) => CATEGORIES.find((c) => c.id === categoryForType(type))!.singular;

function FiledWrong({
  notes,
  patch,
}: {
  notes: readonly EditorNote[];
  patch: NoteActions["patch"];
}) {
  const wrong = useMemo(() => misfiledNotes(notes), [notes]);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  if (wrong.length === 0) return null;
  const file = async ({ note, type }: Misfiled) => {
    setBusy(true);
    await patch(note, `File ${note.title} as ${kindOf(type)}`, { type });
    setBusy(false);
  };
  return (
    <section
      aria-label="Notes without a kind"
      className="space-y-3 rounded border border-primary/50 bg-primary/10 p-3"
    >
      <p>
        {wrong.length === 1
          ? "This note doesn't say what it is about, so it is under Lore."
          : `${wrong.length} notes don't say what they are about, so they are under Lore.`}
      </p>
      <ul className="space-y-3">
        {wrong.slice(0, all ? undefined : FEW).map((m) => (
          <li key={m.note.path} className="space-y-1">
            <p>
              <span className="font-semibold">{m.note.title}</span>{" "}
              <span className="text-xs text-muted-foreground">
                {"tag" in m.why ? `has the tag ${m.why.tag}.` : `is in the folder ${m.why.folder}.`}
              </span>
            </p>
            {m.note.synced ? (
              <Hint>
                It comes from your vault: write &quot;type: {m.type}&quot; in its properties in
                Obsidian, then Sync.
              </Hint>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                aria-label={`File as ${kindOf(m.type)}: ${m.note.title}`}
                onClick={() => void file(m)}
              >
                File as {kindOf(m.type)}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {wrong.length > FEW && (
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${wrong.length}`}
        </Button>
      )}
    </section>
  );
}
