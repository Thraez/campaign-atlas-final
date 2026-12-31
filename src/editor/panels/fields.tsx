/** Form pieces the editor's panels share. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readNumber } from "../model/number";
import { useDraft } from "./useDraft";

export function Panel({
  title,
  onClose,
  takesFocus = false,
  children,
}: {
  title: string;
  onClose?: () => void;
  /** The keyboard goes on from here when it opens. */
  takesFocus?: boolean;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (takesFocus) panel.current?.focus();
  }, [takesFocus]);
  return (
    <section
      ref={panel}
      tabIndex={takesFocus ? -1 : undefined}
      aria-label={title}
      className="flex h-full flex-col focus:outline-none"
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <h2 className="truncate font-display text-base" title={title}>
          {title}
        </h2>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={onClose}
            aria-label="Close"
          >
            <X />
          </Button>
        )}
      </header>
      <div className="editor-scroll editor-panel-body min-h-0 flex-1 space-y-5 p-4 text-sm">
        {children}
      </div>
    </section>
  );
}

/** Over a part of a panel, as on the player site's reading panel. */
const HEADING = "pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground";
/** The open task, the map on screen, the way a tool works: what is on now. */
export const PICKED = "bg-primary/20 text-primary";

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className={HEADING}>{title}</h3>
      {children}
    </div>
  );
}

/** For every tool that draws point by point (`DrawPointsLayer`). */
export const DrawByKeyboard = () => (
  <Hint>
    With the keyboard: move the map under the cross with the arrows, press Space for each point,
    then Enter.
  </Hint>
);

/** Which folded parts are open, so the next pin shows the same ones. */
const opened = new Set<string>();

/** A part of a panel that is folded away until it is wanted. It stays as it was left. */
export function Fold({
  title,
  lazy = false,
  children,
}: {
  title: string;
  /** What is in it is made only once it is open, for a part that asks the server for something. */
  lazy?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => opened.has(title));
  return (
    <details
      open={open}
      className="editor-fold rounded-md border"
      onToggle={(e) => {
        const now = e.currentTarget.open;
        setOpen(now);
        if (now) opened.add(title);
        else opened.delete(title);
      }}
    >
      <summary className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 font-medium hover:bg-secondary">
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        {title}
      </summary>
      <div className="space-y-4 px-3 pb-3 pt-2">{(!lazy || open) && children}</div>
    </details>
  );
}

/** One of two or more, side by side: the picked one is lit, quieter than the panel's main button. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-md border bg-background p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`min-h-8 flex-1 rounded px-2 font-medium ${o.value === value ? PICKED : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="break-words rounded border border-destructive/60 bg-destructive/15 p-2 text-xs"
    >
      {children}
    </p>
  );
}

/** Beside every upload while the content folder is in a public repository. */
export function PublicWarning() {
  return (
    <p className="rounded border border-primary/50 bg-primary/10 p-2 text-xs">
      The files of this atlas are public on the internet, also what players can't see. Use only
      pictures anyone may see.
    </p>
  );
}

/** A labelled control; `children` gets the id its label points at. */
export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs text-muted-foreground">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

const INPUT = "h-9";
const SELECT_LOOK =
  "h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
/** A select as wide as its place; `selectOf` gives one a width of its own. */
export const SELECT = `${SELECT_LOOK} w-full`;
export const selectOf = (width: string) => `${SELECT_LOOK} ${width} shrink-0`;

/** A text field that reports once, on Enter or when it is left. Esc puts the old value back. */
export function TextField({
  label,
  value,
  placeholder,
  onCommit,
  onEnter,
  onTyping,
}: {
  label: string;
  value: string;
  placeholder?: string;
  /** False: refused, so the old value comes back. */
  onCommit: (v: string) => boolean;
  /** Enter was pressed, after `onCommit`: what is in the field. */
  onEnter?: (v: string) => void;
  /** What is typed and not committed yet; null once it is, or dropped. */
  onTyping?: (v: string | null) => void;
}) {
  const draft = useDraft(value, onCommit);
  const { text } = draft;
  const type = (v: string | null) => {
    draft.type(v);
    onTyping?.(v);
  };
  const commit = () => {
    draft.commit();
    onTyping?.(null);
  };
  return (
    <Field label={label}>
      {(id) => (
        <Input
          id={id}
          className={INPUT}
          value={text}
          placeholder={placeholder}
          onChange={(e) => type(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            // In some alphabets Enter also ends the word being typed.
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              commit();
              // What Enter finishes may hand the keyboard to a button, which the
              // same key press would then push: a route's name reopened the tool.
              if (onEnter) e.preventDefault();
              onEnter?.(text);
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              type(null);
            }
          }}
        />
      )}
    </Field>
  );
}

const shown = (n: number | undefined) =>
  n === undefined ? "" : String(Math.round(n * 1000) / 1000);

/** A number field, as `TextField`. Not a number: the old value comes back. Empty: undefined, if allowed. */
export function NumberField({
  label,
  value,
  placeholder,
  optional = false,
  onCommit,
}: {
  label: string;
  value: number | undefined;
  placeholder?: string;
  optional?: boolean;
  onCommit: (v: number | undefined) => boolean;
}) {
  return (
    <TextField
      label={label}
      value={shown(value)}
      placeholder={placeholder}
      onCommit={(t) => {
        if (t.trim() === "") return optional ? onCommit(undefined) : false;
        const n = readNumber(t);
        return Number.isFinite(n) ? onCommit(n) : false;
      }}
    />
  );
}

export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <select id={id} className={SELECT} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** A colour well that reports when it closes, not for every shade passed on the way. */
export function ColorInput({
  id,
  value,
  fallback,
  onCommit,
}: {
  id: string;
  value: string | undefined;
  fallback: string;
  onCommit: (v: string) => void;
}) {
  return (
    <input
      key={value}
      id={id}
      type="color"
      defaultValue={value && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback}
      ref={(el) => {
        // React's onChange is the browser's `input`; `change` fires once, at the end.
        if (el) el.onchange = () => onCommit(el.value);
      }}
      className="h-9 w-14 cursor-pointer rounded-md border border-input bg-background p-1"
    />
  );
}

/** A colour that may be left to the default. */
export function ColorField({
  label,
  value,
  fallback,
  onCommit,
}: {
  label: string;
  value: string | undefined;
  fallback: string;
  onCommit: (v: string | undefined) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <div className="flex items-center gap-2">
          <ColorInput id={id} value={value} fallback={fallback} onCommit={onCommit} />
          {value !== undefined && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${label}: use the usual one`}
              onClick={() => onCommit(undefined)}
            >
              Use the usual one
            </Button>
          )}
        </div>
      )}
    </Field>
  );
}

export function CheckField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="h-4 w-4 accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

/** A share from 0 to 1 on a slider, shown as a percentage. Reports once, when the slider is let go. */
export function RangeField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const now = draft ?? value;
  return (
    <Field label={`${label}: ${Math.round(now * 100)}%`}>
      {(id) => (
        <input
          id={id}
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={now}
          onChange={(e) => setDraft(Number(e.target.value))}
          ref={(el) => {
            // As in ColorInput: the browser's `change` comes once, at the end.
            if (!el) return;
            el.onchange = () => {
              const v = Number(el.value);
              setDraft(null);
              if (v !== value) onCommit(v);
            };
          }}
          className="w-full accent-primary"
        />
      )}
    </Field>
  );
}
