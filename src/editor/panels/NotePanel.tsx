/** The note editor (R-63, ux-flows f): one note's text, what it is, who sees it and where it is. */
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Eye, EyeOff, MapPin, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { categoryForType } from "@/atlas/content/entityCategory";
import { secretMarkerIds } from "@/atlas/content/dmMarkup";
import { noteSecrets, type LockKind } from "@/atlas/content/noteSecrets";
import { noteProblem } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import type { EntityVisibility } from "@/atlas/content/schema";
import { dmMarksText, unknownDmMarks } from "@/atlas/import/unknownDmMarks";
import { pointInPolygon } from "@/atlas/geometry/polygon";
import type { EditorNote } from "../api";
import { allMaps, routesAtPin, updateRegion } from "../model/commands";
import {
  followNote,
  noteOverride,
  placesOf,
  setBelongsTo,
  setNotePicture,
} from "../model/noteCommands";
import { partsOfNote } from "../model/hiddenParts";
import { dateProblem, noteDate } from "../model/noteList";
import { linkIndex, linkProblems, type LinkIndex } from "../model/noteLinks";
import { noteBody, patchNote, withNoteBody, type NotePatch } from "../model/noteText";
import { addSecret, changeSecret, placeSecret, removeSecret } from "../model/secrets";
import { useCharacters } from "../useCharacters";
import { Group, Hint, Panel, Problem, SELECT, SelectField, TextField } from "./fields";
import { HiddenPartsOfNote } from "./HiddenParts";
import { NoteBody } from "./NoteBody";
import { NotePicture } from "./NotePicture";
import { NoteSecrets, type SecretActions } from "./NoteSecrets";
import {
  campaignName,
  nothing,
  PUBLIC_NOTE,
  sees,
  typeOptions,
  type NoteActions,
  type NoteView,
} from "./noteUi";
import { WhoSeesNote } from "./WhoSeesNote";
import { refuse, say } from "../shell/say";

interface Props {
  path: string;
  /** The secret to come in at; a new object each time one is looked up. */
  secret?: { index: number };
  view: NoteView;
  actions: NoteActions;
  onClose: () => void;
}

export function NotePanel({ path, secret, view, actions, onClose }: Props) {
  const { load } = actions;
  const raw = view.texts.get(path);
  const note = view.notes.find((n) => n.path === path);
  const [failed, setFailed] = useState<string | null>(null);

  // Reload and a change on disk drop the text: read it again.
  const missing = raw === undefined;
  useEffect(() => {
    if (!missing) return;
    let left = false;
    setFailed(null);
    void load(path).then((why) => {
      if (!left) setFailed(why);
    });
    return () => {
      left = true;
    };
  }, [load, path, missing]);
  // Undo can take a new note away again.
  const gone = raw === null;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  // Leaving the panel is leaving the text box.
  const { endTyping } = actions;
  useEffect(() => endTyping, [endTyping, path]);

  if (typeof raw !== "string" || !note) {
    return (
      <Panel title={note?.title ?? "Note"} onClose={onClose}>
        {failed ? (
          <Problem>The note can&apos;t be opened. {failed}</Problem>
        ) : (
          <Hint>Opening.</Hint>
        )}
      </Panel>
    );
  }
  if (readNote(raw, path).parseError !== undefined) {
    return (
      <Panel title={note.title} onClose={onClose}>
        <Problem>{noteProblem(raw, path)} Put it right in another program, then come back.</Problem>
      </Panel>
    );
  }
  return (
    <NoteEditor
      key={path}
      note={note}
      raw={raw}
      path={path}
      secret={secret}
      view={view}
      actions={actions}
      onClose={onClose}
    />
  );
}

const words = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x !== "");
const splitWords = (v: string) => [
  ...new Set(
    v
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean),
  ),
];

function NoteEditor({
  note,
  raw,
  path,
  secret,
  view,
  actions,
  onClose,
}: Props & { note: EditorNote; raw: string }) {
  const { set, notes } = view;
  const { synced } = note;
  const source = useMemo(() => readNote(raw, path), [raw, path]);
  const { atlas, data } = source;
  const dmMarks = useMemo(() => unknownDmMarks(source), [source]);
  const index = useMemo(() => linkIndex(notes), [notes]);
  const patch = (label: string, p: NotePatch, command = nothing) => {
    // Not `raw`: the DM may have typed on while a picture was uploaded.
    const now = actions.textNow(path);
    if (typeof now !== "string") return false;
    return actions.run(label, command, new Map([[path, patchNote(now, p)]]));
  };

  const rename = (v: string) => {
    const title = v.trim();
    if (!/[\p{L}\p{N}]/u.test(title)) {
      refuse("A note needs a title.");
      return false;
    }
    const linked = index.into(note.id);
    // Pins and areas know the note by its id, which must not follow the title.
    const id = source.idFromFrontmatter ? {} : { id: note.id };
    if (!patch("Rename note", { title, ...id })) return false;
    const after = linkIndex(notes.map((n) => (n.id === note.id ? { ...n, title } : n))).into(
      note.id,
    );
    const lost = linked.filter((n) => !after.includes(n));
    if (lost.length > 0) {
      say(
        `${lost.map((n) => n.title).join(", ")} still ${lost.length === 1 ? "links" : "link"} to the old name. Add "${note.title}" to Other names to keep that working.`,
      );
    }
    return true;
  };

  const override = noteOverride(set, note);
  const images = words(atlas.images);
  const picture = override?.picture ?? images[0];
  const setPicture = (src: string | null) => {
    // A synced note's text isn't ours: its picture goes in the world's file.
    if (synced || override?.picture) {
      actions.run(src ? "Set picture" : "Take picture away", setNotePicture(note, src));
    } else {
      patch(src ? "Set picture" : "Take picture away", {
        images: [...(src ? [src] : []), ...images.slice(1).filter((i) => i !== src)],
      });
    }
  };

  /** The text as it reads on the site, instead of the box to write in. */
  const [reading, setReading] = useState(synced);
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  /** The secret that was just added: its fields come into view, ready to fill in. */
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const characters = useCharacters(note.world);
  const setText = (label: string, text: string) =>
    actions.run(label, nothing, new Map([[path, text]]));
  const secretActions: SecretActions = {
    add: (lock: LockKind) => {
      const added = addSecret(raw, lock, caret.current);
      if (setText("Add a secret", added.raw)) setNewSecret(added.id);
    },
    change: (s, label, p) => setText(label, changeSecret(raw, s.index, p)),
    type: (s, reveal) => actions.type(path, changeSecret(raw, s.index, { reveal })),
    endTyping: actions.endTyping,
    remove: (s) => void setText("Remove a secret", removeSecret(raw, s.index)),
    place: (s) =>
      void setText(
        "Put a secret in the text",
        withNoteBody(raw, placeSecret(noteBody(raw), s.id, caret.current).value),
      ),
    find: (s) => {
      // The preview has no text box: go back to writing first.
      if (!box.current) flushSync(() => setReading(false));
      const el = box.current;
      if (!el) return;
      const id = secretMarkerIds(el.value).find((x) => x.trim() === s.id) ?? s.id;
      const at = el.value.indexOf(`{{secret:${id}}}`);
      el.focus();
      el.setSelectionRange(at, at + id.length + "{{secret:}}".length);
      el.scrollIntoView({ block: "nearest" });
    },
    keys: () => actions.keys(note.world, path),
  };
  const seenBy = set.atlas.campaigns.filter((c) => sees(view, c, note.id));
  const hasSecrets = noteSecrets(raw).length > 0;

  const isMonument = note.type.toLowerCase() === "monument";
  const summary = atlas.summary ?? data.summary;
  return (
    <Panel title={note.title} onClose={onClose}>
      <p className="flex items-start gap-2 text-xs">
        {seenBy.length > 0 ? (
          <>
            <Eye className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            Players of {seenBy.map((c) => campaignName(set, c)).join(" and ")} get this note.
          </>
        ) : (
          <>
            <EyeOff className="h-4 w-4 shrink-0" aria-hidden />
            Hidden: no players get this note.
          </>
        )}
      </p>
      {synced ? (
        <p className="rounded border border-primary/50 bg-primary/10 p-2 text-xs">
          From your vault: change the text in Obsidian, then Sync. You can still place this note,
          choose who sees it and give it a picture here.
        </p>
      ) : (
        <>
          {view.isPublic && (note.secret || hasSecrets) && (
            <p className="rounded border border-primary/50 bg-primary/10 p-2 text-xs">
              {PUBLIC_NOTE}
            </p>
          )}
          <TextField label="Title" value={note.title} onCommit={rename} />
          <SelectField
            label="What is it about?"
            value={note.type}
            options={typeOptions(notes, note.type)}
            onChange={(type) => patch("Change what the note is about", { type })}
          />
          <TextField
            label="Summary"
            value={typeof summary === "string" ? summary.trim() : ""}
            placeholder="One or two sentences"
            onCommit={(v) => patch("Change summary", { summary: v.trim() })}
          />
          <div className="space-y-1">
            <TextField
              label="When it happened"
              value={note.date ?? ""}
              placeholder="Not on the timeline"
              onCommit={(v) => {
                const date = v.trim();
                const problem = date && dateProblem(set, note.world, date);
                if (problem) refuse(problem);
                return !problem && patch("Change when it happened", { date });
              }}
            />
            <Hint>
              {note.date
                ? `On the timeline: ${noteDate(set, note)?.label ?? note.date}.`
                : "Year, month and day in numbers, such as 212-04-09. The timeline lists the note there. You can leave out the day or the month."}
            </Hint>
          </div>
        </>
      )}
      <NoteBody
        note={note}
        raw={raw}
        view={view}
        actions={actions}
        characters={characters}
        reading={reading}
        onReading={setReading}
        box={box}
        caret={caret}
        onSecret={secretActions.add}
        onType={(body) => actions.type(path, withNoteBody(raw, body))}
        onLeave={actions.endTyping}
        onCreate={(title, body) => {
          const made = actions.create(
            { world: note.world, title, type: "note" },
            { notes: new Map([[path, withNoteBody(raw, body)]]) },
          );
          if (made) say(`Made the note ${title}. It is hidden from players.`);
        }}
      />
      {dmMarks.length > 0 && <Problem>{dmMarksText("This note", dmMarks, synced)}</Problem>}
      <LinkProblems note={note} index={index} view={view} actions={actions} />
      <HiddenPartsOfNote note={note} view={view} actions={actions} characters={characters} />
      <NoteSecrets
        raw={raw}
        readOnly={synced}
        seen={seenBy.length > 0}
        characters={characters}
        added={newSecret}
        lookedUp={secret}
        actions={secretActions}
      />
      <WhoSeesNote note={note} view={view} run={actions.run}>
        {!synced && (
          <SelectField
            label="The note itself"
            value={note.secret ? "dm" : note.visibility}
            options={[
              { value: "player", label: "Players" },
              { value: "rumor", label: "Players, as a rumour" },
              { value: "dm", label: "DM only" },
            ]}
            onChange={(v) => {
              const visibility = v as EntityVisibility;
              patch("Change who sees the note", { visibility }, followNote(note, visibility));
            }}
          />
        )}
      </WhoSeesNote>
      {(isMonument || categoryForType(note.type) !== "lore" || picture) && (
        <NotePicture
          note={note}
          picture={picture}
          view={view}
          actions={actions}
          onPicture={setPicture}
        />
      )}
      {isMonument && <FeaturedIn note={note} view={view} />}
      <Places note={note} view={view} actions={actions} />
      {categoryForType(note.type) === "characters" && (
        <BelongsTo note={note} view={view} actions={actions} />
      )}
      {!synced && (
        <Group title="Found by">
          <TextField
            label="Other names, with commas between them"
            value={words(atlas.aliases ?? data.aliases).join(", ")}
            onCommit={(v) => patch("Change other names", { aliases: splitWords(v) })}
          />
          <TextField
            label="Tags, with commas between them"
            value={words(atlas.tags ?? data.tags).join(", ")}
            onCommit={(v) => patch("Change tags", { tags: splitWords(v) })}
          />
          <Hint>Players who see the note see these too.</Hint>
        </Group>
      )}
      <Backlinks note={note} index={index} actions={actions} />
      {!synced && <DeleteNote note={note} index={index} view={view} actions={actions} />}
    </Panel>
  );
}

function LinkProblems({
  note,
  index,
  view,
  actions,
}: {
  note: EditorNote;
  index: LinkIndex;
  view: NoteView;
  actions: NoteActions;
}) {
  const { set, notes } = view;
  const shownParts = partsOfNote(set, note, view.isPublic).rows.flatMap((r) =>
    r.to === "everyone" ? [r.part.text] : [],
  );
  const problems = linkProblems(
    note,
    notes,
    index,
    set.atlas.campaigns,
    (c, id) => sees(view, c, id),
    shownParts,
  );
  return (
    <>
      {problems.map(({ target, note: to, campaigns }) =>
        to ? (
          <Problem key={target}>
            Players of {campaigns.map((c) => campaignName(set, c)).join(" and ")} get this note but
            not {to.title}. They see &quot;…&quot; in place of the link.{" "}
            <button type="button" className="underline" onClick={() => actions.edit(to.path)}>
              Open {to.title}
            </button>
          </Problem>
        ) : (
          <Hint key={target}>
            No note is called &quot;{target}&quot;, so that link leads nowhere.
          </Hint>
        ),
      )}
    </>
  );
}

/** The areas players see that a monument's pin is in: their stories show its picture. */
function FeaturedIn({ note, view }: { note: EditorNote; view: NoteView }) {
  const { set } = view;
  return (
    <Group title="Shown in the story of">
      <ul className="space-y-1">
        {set.atlas.campaigns.map((c) => {
          const v = view.verdictsFor(c);
          const areas = placesOf(set, note.id).flatMap(({ mapId, pin }) => {
            if (pin === undefined || v.pin(mapId, pin)) return [];
            const map = allMaps(set).find((m) => m.map.id === mapId)!.map;
            const { x, y } = map.pins![pin];
            return (map.regions ?? []).flatMap((r) =>
              !v.region(mapId, r.id) && pointInPolygon(x, y, r.points) ? [r.name] : [],
            );
          });
          return (
            <li key={c}>
              {campaignName(set, c)}:{" "}
              {areas.length > 0 ? [...new Set(areas)].join(", ") : "no area these players see"}
            </li>
          );
        })}
      </ul>
      <Hint>Put its pin inside an area that players see.</Hint>
    </Group>
  );
}

function Places({
  note,
  view,
  actions,
}: {
  note: EditorNote;
  view: NoteView;
  actions: NoteActions;
}) {
  const { set } = view;
  const places = placesOf(set, note.id);
  const areas = allMaps(set).flatMap(({ world, map }) =>
    world !== note.world
      ? []
      : (map.regions ?? []).flatMap((r) =>
          r.entityId === note.id ? [] : [{ map, region: r, key: JSON.stringify([map.id, r.id]) }],
        ),
  );
  const attach = (key: string) => {
    const to = areas.find((a) => a.key === key);
    if (!to) return;
    const wasSeen = set.atlas.campaigns.filter(
      (c) => !view.verdictsFor(c).region(to.map.id, to.region.id) && !sees(view, c, note.id),
    );
    const command = updateRegion(to.map.id, to.region.id, { entityId: note.id });
    if (actions.run("Attach note to area", command) && wasSeen.length > 0) {
      say(
        `Players of ${wasSeen.map((c) => campaignName(set, c)).join(" and ")} no longer see ${to.region.name}: an area is hidden with its note.`,
      );
    }
  };
  return (
    <Group title="Where it is">
      {places.length === 0 && <Hint>On no map yet.</Hint>}
      <ul className="space-y-1">
        {places.map((p) => (
          <li key={`${p.mapId} ${p.pin ?? p.area?.id}`}>
            <Button
              size="sm"
              variant="ghost"
              className="w-full justify-start px-2"
              onClick={() => actions.go(p)}
            >
              <span className="truncate">
                {p.area ? `The area ${p.area.name} on ${p.mapName}` : `A pin on ${p.mapName}`}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        onClick={() => actions.place(note.id)}
      >
        <MapPin /> Place on map
      </Button>
      {areas.length > 0 && (
        <select
          aria-label="Attach it to an area"
          className={SELECT}
          value=""
          onChange={(e) => attach(e.target.value)}
        >
          <option value="">Attach it to an area</option>
          {areas.map(({ key, map, region }) => (
            <option key={key} value={key}>
              {region.name} on {map.name}
              {region.entityId ? " (has a note, replaces it)" : ""}
            </option>
          ))}
        </select>
      )}
    </Group>
  );
}

function BelongsTo({
  note,
  view,
  actions,
}: {
  note: EditorNote;
  view: NoteView;
  actions: NoteActions;
}) {
  const { set } = view;
  const now = noteOverride(set, note)?.belongsTo ?? [];
  const maps = set.worlds.get(note.world)?.maps ?? [];
  if (maps.length === 0) return null;
  return (
    <Group title="Belongs to">
      <ul className="max-h-48 space-y-1 overflow-y-auto">
        {maps.map((m) => (
          <li key={m.id}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={now.includes(m.id)}
                onChange={(e) =>
                  actions.run(
                    "Change where they belong",
                    setBelongsTo(
                      note,
                      e.target.checked ? [...now, m.id] : now.filter((x) => x !== m.id),
                    ),
                  )
                }
              />
              {m.name}
            </label>
          </li>
        ))}
      </ul>
      <Hint>
        The stories of these maps list this person, without saying where on the map they are.
      </Hint>
    </Group>
  );
}

function Backlinks({
  note,
  index,
  actions,
}: {
  note: EditorNote;
  index: LinkIndex;
  actions: NoteActions;
}) {
  const from = index.into(note.id);
  return (
    <Group title="Notes that link here">
      {from.length === 0 && <Hint>None yet.</Hint>}
      <ul className="space-y-1">
        {from.map((n) => (
          <li key={n.path}>
            <Button
              size="sm"
              variant="ghost"
              className="w-full justify-start px-2"
              onClick={() => actions.edit(n.path)}
            >
              <span className="truncate">{n.title}</span>
            </Button>
          </li>
        ))}
      </ul>
    </Group>
  );
}

function DeleteNote({
  note,
  index,
  view,
  actions,
}: {
  note: EditorNote;
  index: LinkIndex;
  view: NoteView;
  actions: NoteActions;
}) {
  const from = index.into(note.id);
  const places = placesOf(view.set, note.id);
  const pins = places.filter((p) => p.pin !== undefined);
  const areas = places.flatMap((p) => (p.area ? [p.area.name] : []));
  const routes = allMaps(view.set).flatMap(({ map }) =>
    pins.flatMap((p) => (p.mapId === map.id ? routesAtPin(map, p.pin!).map((r) => r.name) : [])),
  );
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" className="w-full">
          <Trash2 /> Delete note
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {note.title}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              {pins.length > 0 && (
                <p>Its pins go too: {[...new Set(pins.map((p) => p.mapName))].join(", ")}.</p>
              )}
              {routes.length > 0 && (
                <p>
                  {routes.join(", ")} stopped at its pin. The line stays, but it is DM only from
                  then on.
                </p>
              )}
              {areas.length > 0 && <p>These areas lose their note: {areas.join(", ")}.</p>}
              {from.length > 0 && (
                <p>
                  These notes link to it: {from.map((n) => n.title).join(", ")}. Players see
                  &quot;…&quot; in place of such a link.
                </p>
              )}
              <p>
                The text moves to the archive folder of its world. You can undo this. While it is
                there its name counts as secret: publishing stops if players see that name, on a map
                or an area too, unless they get another note with the same name.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={() => actions.remove(note)}>Delete note</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
