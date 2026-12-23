/**
 * A note's text (R-63): a plain text box with a few buttons, a list of notes
 * after `[[`, and the text as it reads on the site.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Bold, EyeOff, Heading2, Italic, Link2, List, Quote, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { wrapInline, type InsertResult } from "@/atlas/editor/textareaInsert";
import { applyToolbarAction, type ToolbarActionId } from "@/atlas/editor/toolbarActions";
import {
  applyCompletion,
  filterEntities,
  getAutocompleteContext,
} from "@/atlas/editor/wikilinkAutocomplete";
import type { EditorNote } from "../api";
import { dmHtml, playerHtml } from "../model/noteLinks";
import { noteBody } from "../model/noteText";
import { Field, SELECT } from "./fields";
import { campaignName, sees, typeName, type NoteView } from "./noteUi";

const TOOLS: { id: ToolbarActionId; label: string; icon: LucideIcon }[] = [
  { id: "bold", label: "Bold", icon: Bold },
  { id: "italic", label: "Italic", icon: Italic },
  { id: "heading", label: "Heading", icon: Heading2 },
  { id: "list", label: "List", icon: List },
  { id: "quote", label: "Quote", icon: Quote },
  { id: "wikilink", label: "Link to a note", icon: Link2 },
];

export function NoteBody({
  note,
  raw,
  view,
  onType,
  onLeave,
  onCreate,
}: {
  note: EditorNote;
  /** The whole note. */
  raw: string;
  view: NoteView;
  onType: (body: string) => void;
  onLeave: () => void;
  /** Make a note called `title`; `body` is this note's text with the link to it. */
  onCreate: (title: string, body: string) => void;
}) {
  const [reading, setReading] = useState(note.synced);
  return (
    <div className="space-y-2">
      <div role="group" aria-label="The text" className="flex gap-1">
        {[false, true].map((r) => (
          <Button
            key={String(r)}
            size="sm"
            variant={reading === r ? "secondary" : "ghost"}
            aria-pressed={reading === r}
            onClick={() => setReading(r)}
          >
            {r ? "Preview" : note.synced ? "Text" : "Write"}
          </Button>
        ))}
      </div>
      {reading ? (
        <Reading note={note} raw={raw} view={view} />
      ) : (
        <Writing
          value={noteBody(raw)}
          readOnly={note.synced}
          notes={view.notes}
          onType={onType}
          onLeave={onLeave}
          onCreate={onCreate}
        />
      )}
    </div>
  );
}

function Reading({ note, raw, view }: { note: EditorNote; raw: string; view: NoteView }) {
  const [reader, setReader] = useState("");
  const html = useMemo(
    () =>
      reader
        ? playerHtml(note, raw, view.notes, (n) => !sees(view, reader, n.id))
        : dmHtml(note, raw),
    [note, raw, view, reader],
  );
  return (
    <>
      <Field label="Read it as">
        {(id) => (
          <select
            id={id}
            className={SELECT}
            value={reader}
            onChange={(e) => setReader(e.target.value)}
          >
            <option value="">You, the DM</option>
            {view.set.atlas.campaigns.map((c) => (
              <option key={c} value={c}>
                Players of {campaignName(view.set, c)}
              </option>
            ))}
          </select>
        )}
      </Field>
      {reader && !sees(view, reader, note.id) ? (
        <p>These players don&apos;t get this note.</p>
      ) : (
        <div
          data-testid="note-preview"
          className="atlas-prose max-w-none"
          // Sanitized by the site's own renderer.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </>
  );
}

function Writing({
  value,
  readOnly,
  notes,
  onType,
  onLeave,
  onCreate,
}: {
  value: string;
  readOnly: boolean;
  notes: readonly EditorNote[];
  onType: (body: string) => void;
  onLeave: () => void;
  onCreate: (title: string, body: string) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  /** Where a `[[` list was closed with Esc. */
  const [closed, setClosed] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const select = useRef<[number, number] | null>(null);

  // After a change made for the DM, the caret goes where it belongs.
  useLayoutEffect(() => {
    if (!select.current || !box.current) return;
    box.current.setSelectionRange(...select.current);
    setCaret(select.current[0]);
    select.current = null;
  }, [value]);

  const context = readOnly || !focused ? null : getAutocompleteContext(value, caret);
  const linking = context?.type === "entity" && context.triggerStart !== closed ? context : null;
  const query = linking?.query.trim() ?? "";
  const items = linking ? filterEntities(notes as EditorNote[], query) : [];
  const mayCreate =
    /[\p{L}\p{N}]/u.test(query) &&
    !/[|#]/.test(query) &&
    !notes.some((n) => n.title.toLowerCase() === query.toLowerCase());
  const count = items.length + (mayCreate ? 1 : 0);
  const at = Math.min(active, Math.max(0, count - 1));

  /** Put a changed text in the box as if it was typed, so the box's own undo knows it. */
  const insert = (r: InsertResult) => {
    const el = box.current;
    if (!el) return;
    let a = 0;
    while (a < value.length && a < r.value.length && value[a] === r.value[a]) a++;
    let b = 0;
    while (
      b < value.length - a &&
      b < r.value.length - a &&
      value[value.length - 1 - b] === r.value[r.value.length - 1 - b]
    )
      b++;
    el.focus();
    el.setSelectionRange(a, value.length - b);
    select.current = [r.selStart, r.selEnd];
    const typed = document.execCommand?.("insertText", false, r.value.slice(a, r.value.length - b));
    if (!typed) onType(r.value);
  };

  const completed = (title: string) => {
    const end = box.current?.selectionEnd ?? caret;
    return applyCompletion(value, linking!, value.startsWith("]]", end) ? end + 2 : end, title);
  };
  const choose = (i: number) => {
    if (i < items.length) return insert(completed(items[i].title));
    const r = completed(query);
    select.current = [r.selStart, r.selEnd];
    onCreate(query, r.value);
  };

  const act = (change: (v: string, start: number, end: number) => InsertResult) => {
    const el = box.current;
    if (el) insert(change(value, el.selectionStart, el.selectionEnd));
  };

  const row = (i: number) =>
    `flex w-full items-center gap-2 rounded px-2 py-1.5 text-left ${i === at ? "bg-primary/20" : "hover:bg-secondary"}`;
  // Keeps the caret in the box when a button is pressed.
  const stay = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="space-y-2">
      {!readOnly && (
        <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-1">
          {TOOLS.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label={label}
              title={label}
              onMouseDown={stay}
              onClick={() => act((v, s, e) => applyToolbarAction(id, v, s, e))}
            >
              <Icon />
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            title="Players never get what is between the %% marks"
            onMouseDown={stay}
            onClick={() => act((v, s, e) => wrapInline(v, s, e, "%%", "%%", "only you see this"))}
          >
            <EyeOff /> DM only
          </Button>
        </div>
      )}
      <textarea
        ref={box}
        aria-label="Text"
        readOnly={readOnly}
        value={value}
        rows={16}
        spellCheck
        placeholder="Write here. Type [[ to link to another note."
        aria-expanded={!!linking && count > 0}
        aria-controls={linking ? "note-links" : undefined}
        aria-activedescendant={linking && count > 0 ? `note-link-${at}` : undefined}
        className="w-full resize-y rounded-md border border-input bg-background p-2 font-mono text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(e) => {
          setCaret(e.target.selectionStart);
          setActive(0);
          onType(e.target.value);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setClosed(null);
          onLeave();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            if (linking && count > 0) setClosed(linking.triggerStart);
            else e.currentTarget.blur();
          } else if (linking && count > 0) {
            if (e.key === "ArrowDown") setActive((at + 1) % count);
            else if (e.key === "ArrowUp") setActive((at + count - 1) % count);
            else if (e.key === "Enter" || e.key === "Tab") choose(at);
            else return;
            e.preventDefault();
          }
        }}
      />
      {linking && count > 0 && (
        <ul
          id="note-links"
          role="listbox"
          aria-label="Notes to link to"
          className="max-h-56 space-y-1 overflow-y-auto rounded-md border bg-popover p-1"
        >
          {items.map((n, i) => (
            <li
              key={n.id}
              id={`note-link-${i}`}
              role="option"
              aria-selected={i === at}
              className={row(i)}
              onMouseDown={stay}
              onClick={() => choose(i)}
            >
              <span className="min-w-0 flex-1 truncate">{n.title}</span>
              <span className="text-xs text-muted-foreground">{typeName(n.type)}</span>
            </li>
          ))}
          {mayCreate && (
            <li
              id={`note-link-${items.length}`}
              role="option"
              aria-selected={items.length === at}
              className={row(items.length)}
              onMouseDown={stay}
              onClick={() => choose(items.length)}
            >
              Create note &quot;{query}&quot;
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
