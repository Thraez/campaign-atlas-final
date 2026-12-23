/** Form pieces the editor's panels share. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readNumber } from "../model/number";

export function Panel({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <h2 className="truncate font-display text-base">{title}</h2>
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
      <div className="flex-1 space-y-5 overflow-y-auto p-4 text-sm">{children}</div>
    </section>
  );
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
      {children}
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded border border-destructive/60 bg-destructive/15 p-2 text-xs">
      {children}
    </p>
  );
}

/** Beside every upload while the content folder is in a public repository. */
export function PublicWarning() {
  return (
    <p className="rounded border border-primary/50 bg-primary/10 p-2 text-xs">
      This test world is public: use invented maps only.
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
}: {
  label: string;
  value: string;
  placeholder?: string;
  /** False: refused, so the old value comes back. */
  onCommit: (v: string) => boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  // Taken off the page while it is typed in, as when the wheel goes to another
  // map: there is no blur then.
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  useEffect(() => () => latest.current(), []);
  return (
    <Field label={label}>
      {(id) => (
        <Input
          id={id}
          className={INPUT}
          value={draft ?? value}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(null);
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
