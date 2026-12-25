/**
 * A note's text (R-63, R-72): a plain text box with the common buttons in view
 * and the rest under More, a list of notes after `[[` and of pictures after
 * `![[`, and the text as it reads on the site.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Bold,
  ChevronDown,
  EyeOff,
  Heading2,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  Quote,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { LockKind } from "@/atlas/content/noteSecrets";
import { prefixLines, wrapInline, type InsertResult } from "@/atlas/editor/textareaInsert";
import {
  applyCompletion,
  filterEntities,
  filterImages,
  getAutocompleteContext,
} from "@/atlas/editor/wikilinkAutocomplete";
import { smallImageUrl, type EditorNote } from "../api";
import {
  CALLOUTS,
  insertCallout,
  insertCode,
  insertFootnote,
  insertTable,
  insertTemplate,
  TEMPLATES,
  toggleMark,
} from "../model/noteInsert";
import { pictureName, useNotePictures } from "../useNotePictures";
import { choicesOf } from "../model/hiddenParts";
import { dmHtml, playerHtml } from "../model/noteLinks";
import { noteBody } from "../model/noteText";
import { layerPath } from "../model/tree";
import { Field, Hint, SELECT } from "./fields";
import { campaignName, sees, typeName, type NoteActions, type NoteView } from "./noteUi";
import { caretBottom } from "./caretBottom";
import { PictureChooser } from "./PictureChooser";

/** A change to the text, given what is selected. */
type Change = (value: string, start: number, end: number) => InsertResult;

const bold: Change = (v, s, e) => toggleMark(v, s, e, "**");
const italic: Change = (v, s, e) => toggleMark(v, s, e, "*");
/** `[[` alone opens the list of notes. */
const link: Change = (v, s, e) =>
  s === e
    ? { value: `${v.slice(0, s)}[[${v.slice(s)}`, selStart: s + 2, selEnd: s + 2 }
    : wrapInline(v, s, e, "[[", "]]");

const TOOLS: { label: string; key?: string; icon: LucideIcon; change: Change }[] = [
  { label: "Bold", key: "b", icon: Bold, change: bold },
  { label: "Italic", key: "i", icon: Italic, change: italic },
  { label: "Heading", icon: Heading2, change: (v, s, e) => prefixLines(v, s, e, "## ") },
  { label: "List", icon: List, change: (v, s, e) => prefixLines(v, s, e, "- ") },
  { label: "Quote", icon: Quote, change: (v, s, e) => prefixLines(v, s, e, "> ") },
  { label: "Link to a note", key: "k", icon: Link2, change: link },
];

const MORE: { label: string; change: Change }[] = [
  { label: "Highlight", change: (v, s, e) => toggleMark(v, s, e, "==") },
  { label: "Footnote", change: insertFootnote },
  { label: "Code", change: insertCode },
  { label: "Task", change: (v, s, e) => prefixLines(v, s, e, "- [ ] ") },
  { label: "Table", change: insertTable },
];

export function NoteBody({
  note,
  raw,
  view,
  actions,
  characters,
  reading,
  onReading,
  box,
  caret,
  onType,
  onLeave,
  onCreate,
  onSecret,
}: {
  note: EditorNote;
  /** The whole note. */
  raw: string;
  view: NoteView;
  actions: Pick<NoteActions, "pictures" | "upload">;
  /** Who has a player key; null when not known. */
  characters: readonly string[] | null;
  /** Show the text as it reads, not the box to write in. */
  reading: boolean;
  onReading: (reading: boolean) => void;
  /** The text box, while it is there. */
  box: RefObject<HTMLTextAreaElement>;
  /** Where the caret is or was in it. */
  caret: MutableRefObject<number | null>;
  onType: (body: string) => void;
  onLeave: () => void;
  /** Make a note called `title`; `body` is this note's text with the link to it. */
  onCreate: (title: string, body: string) => void;
  onSecret: (lock: LockKind) => void;
}) {
  return (
    <div className="space-y-2">
      <div role="group" aria-label="The text" className="flex gap-1">
        {[false, true].map((r) => (
          <Button
            key={String(r)}
            size="sm"
            variant={reading === r ? "secondary" : "ghost"}
            aria-pressed={reading === r}
            onClick={() => onReading(r)}
          >
            {r ? "Preview" : note.synced ? "Text" : "Write"}
          </Button>
        ))}
      </div>
      {reading ? (
        <Reading note={note} raw={raw} view={view} characters={characters} />
      ) : (
        <Writing
          value={noteBody(raw)}
          note={note}
          view={view}
          actions={actions}
          box={box}
          caretRef={caret}
          onType={onType}
          onLeave={onLeave}
          onCreate={onCreate}
          onSecret={onSecret}
        />
      )}
    </div>
  );
}

function Reading({
  note,
  raw,
  view,
  characters,
}: {
  note: EditorNote;
  raw: string;
  view: NoteView;
  characters: readonly string[] | null;
}) {
  const [reader, setReader] = useState("");
  const html = useMemo(
    () =>
      reader
        ? playerHtml(note, raw, view.notes, (n) => !sees(view, reader, n.id), characters, {
            choices: choicesOf(view.set, note.world),
            isPublic: view.isPublic,
          })
        : dmHtml(note, raw),
    [note, raw, view, reader, characters],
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
  note,
  view,
  actions,
  box,
  caretRef,
  onType,
  onLeave,
  onCreate,
  onSecret,
}: {
  value: string;
  note: EditorNote;
  view: NoteView;
  actions: Pick<NoteActions, "pictures" | "upload">;
  box: RefObject<HTMLTextAreaElement>;
  caretRef: MutableRefObject<number | null>;
  onType: (body: string) => void;
  onLeave: () => void;
  onCreate: (title: string, body: string) => void;
  onSecret: (lock: LockKind) => void;
}) {
  const { notes } = view;
  const readOnly = note.synced;
  const [caret, showCaret] = useState(0);
  const setCaret = (at: number) => {
    caretRef.current = at;
    showCaret(at);
  };
  const [active, setActive] = useState(0);
  /** Where a `[[` list was closed with Esc. */
  const [closed, setClosed] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const [picking, setPicking] = useState(false);
  const select = useRef<[number, number] | null>(null);

  // After a change made for the DM, the caret goes where it belongs.
  useLayoutEffect(() => {
    if (!select.current || !box.current) return;
    box.current.setSelectionRange(...select.current);
    caretRef.current = select.current[0];
    showCaret(select.current[0]);
    select.current = null;
  }, [value, box, caretRef]);

  const context = readOnly || !focused ? null : getAutocompleteContext(value, caret);
  const linking = context && context.triggerStart !== closed ? context : null;
  const query = linking?.query.trim() ?? "";
  const forPicture = linking?.type === "image";
  const pictures = useNotePictures(view.set, note.world, actions.pictures, forPicture);
  const items: { key: string; label: string; kind?: string; src?: string }[] = !linking
    ? []
    : forPicture
      ? filterImages((pictures.list ?? []).map(pictureName), query).map((name) => ({
          key: name,
          label: name,
          src: smallImageUrl(layerPath(note.world, `images/${name}`)),
        }))
      : filterEntities(notes as EditorNote[], query).map((n) => ({
          key: n.id,
          label: n.title,
          kind: typeName(n.type),
        }));
  const mayCreate =
    linking?.type === "entity" &&
    /[\p{L}\p{N}]/u.test(query) &&
    !/[|#]/.test(query) &&
    !notes.some((n) => n.title.toLowerCase() === query.toLowerCase());
  const count = items.length + (mayCreate ? 1 : 0);
  const at = Math.min(active, Math.max(0, count - 1));

  /** Until something is, Ctrl+Z in the box is for the atlas. */
  const [typed, setTyped] = useState(value !== "");
  // An empty note is there to be written: what the DM types next goes in it.
  useEffect(() => {
    if (value === "" && !readOnly && document.activeElement === document.body) box.current?.focus();
    // Once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The list goes under the line being typed, over the text: the box is taller than the screen.
  const list = useRef<HTMLUListElement>(null);
  const [listTop, setListTop] = useState(0);
  const listFrom = count > 0 ? linking?.triggerStart : undefined;
  useLayoutEffect(() => {
    if (listFrom === undefined || !box.current) return;
    setListTop(caretBottom(box.current, listFrom) + 4);
  }, [listFrom, box]);
  useLayoutEffect(() => {
    if (listFrom !== undefined) list.current?.scrollIntoView?.({ block: "nearest" });
  }, [listFrom, listTop]);
  // Keep the row the arrow keys are on in view.
  useLayoutEffect(() => {
    list.current?.children[at]?.scrollIntoView?.({ block: "nearest" });
  }, [at]);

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
    if (i < items.length) return insert(completed(items[i].label));
    const r = completed(query);
    select.current = [r.selStart, r.selEnd];
    onCreate(query, r.value);
  };

  const act = (change: Change) => {
    const el = box.current;
    if (el) insert(change(value, el.selectionStart, el.selectionEnd));
  };
  // An open menu holds the focus: what was picked in it is done once it is closed.
  const picked = useRef<(() => void) | null>(null);
  const later = (what: () => void) => {
    picked.current = what;
  };

  const row = (i: number) =>
    `flex w-full items-center gap-2 rounded px-2 py-1.5 text-left ${i === at ? "bg-primary/20" : "hover:bg-secondary"}`;
  // Keeps the caret in the box when a button is pressed.
  const stay = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="space-y-2">
      {!readOnly && (
        <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-0.5 xl:gap-1">
          {TOOLS.map(({ label, key, icon: Icon, change }) => (
            <Button
              key={label}
              size="icon"
              variant="ghost"
              className="h-8 w-7 xl:w-8"
              aria-label={label}
              title={key ? `${label} (Ctrl+${key.toUpperCase()})` : label}
              onMouseDown={stay}
              onClick={() => act(change)}
            >
              <Icon />
            </Button>
          ))}
          <Button
            size="icon"
            variant={picking ? "secondary" : "ghost"}
            className="h-8 w-7 xl:w-8"
            aria-label="Picture"
            aria-expanded={picking}
            title="Picture"
            onMouseDown={stay}
            onClick={() => setPicking(!picking)}
          >
            <ImageIcon />
          </Button>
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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-8 px-2">
                More <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={(e) => {
                if (!picked.current) return;
                e.preventDefault();
                picked.current();
                picked.current = null;
              }}
            >
              <DropdownMenuItem onSelect={() => later(() => onSecret("character"))}>
                Secret for one character
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => later(() => onSecret("password"))}>
                Secret behind a password
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <SubMenu label="Template">
                {TEMPLATES.map((t) => (
                  <DropdownMenuItem
                    key={t.name}
                    onSelect={() => later(() => act((v, s) => insertTemplate(v, s, t)))}
                  >
                    {t.name}
                  </DropdownMenuItem>
                ))}
              </SubMenu>
              <SubMenu label="Callout">
                {CALLOUTS.map(([type, label]) => (
                  <DropdownMenuItem
                    key={type}
                    onSelect={() => later(() => act((v, s) => insertCallout(v, s, type)))}
                  >
                    {label}
                  </DropdownMenuItem>
                ))}
              </SubMenu>
              <DropdownMenuSeparator />
              {MORE.map(({ label, change }) => (
                <DropdownMenuItem key={label} onSelect={() => later(() => act(change))}>
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {picking && (
        <div className="rounded-md border p-2">
          <PictureChooser
            set={view.set}
            world={note.world}
            actions={actions}
            onPick={(src) => {
              setPicking(false);
              const at = `![[${pictureName(src)}]]`;
              act((v, _s, e) => ({
                value: v.slice(0, e) + at + v.slice(e),
                selStart: e + at.length,
                selEnd: e + at.length,
              }));
            }}
          />
        </div>
      )}
      <div className="relative">
        <textarea
          ref={box}
          aria-label="Text"
          data-nothing-typed={typed ? undefined : ""}
          readOnly={readOnly}
          value={value}
          rows={16}
          spellCheck
          placeholder="Write here. Type [[ to link to another note, ![[ for a picture."
          aria-expanded={!!linking && count > 0}
          aria-controls={linking ? "note-links" : undefined}
          aria-activedescendant={linking && count > 0 ? `note-link-${at}` : undefined}
          className="w-full resize-y rounded-md border border-input bg-background p-3 text-[0.9375rem] leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onChange={(e) => {
            setCaret(e.target.selectionStart);
            setActive(0);
            setTyped(true);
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
            } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
              const tool = TOOLS.find((t) => t.key === e.key.toLowerCase());
              if (!tool || readOnly) return;
              e.preventDefault();
              act(tool.change);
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
            ref={list}
            id="note-links"
            role="listbox"
            aria-label={forPicture ? "Pictures to show" : "Notes to link to"}
            style={{ top: listTop }}
            className="absolute inset-x-2 z-20 max-h-56 space-y-1 overflow-y-auto rounded-md border bg-popover p-1 shadow-lg"
          >
            {items.map((n, i) => (
              <li
                key={n.key}
                id={`note-link-${i}`}
                role="option"
                aria-selected={i === at}
                className={row(i)}
                onMouseDown={stay}
                onClick={() => choose(i)}
              >
                {n.src && (
                  <img src={n.src} alt="" className="h-8 w-10 shrink-0 rounded object-cover" />
                )}
                <span className="min-w-0 flex-1 truncate">{n.label}</span>
                {n.kind && <span className="text-xs text-muted-foreground">{n.kind}</span>}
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
      {forPicture && pictures.list && items.length === 0 && (
        <Hint>No picture is called that. The picture button above can upload one.</Hint>
      )}
    </div>
  );
}

function SubMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent>{children}</DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
