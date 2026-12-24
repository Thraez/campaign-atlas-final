/**
 * The secrets of a note (R-72): text for one character's player, or behind a
 * password. Players get it locked; everything here says who can open it.
 */
import { useEffect, useRef } from "react";
import { KeyRound, Lock, LocateFixed, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  isInText,
  noteSecrets,
  secretProblem,
  type LockKind,
  type NoteSecret,
} from "@/atlas/content/noteSecrets";
import type { SecretPatch } from "../model/secrets";
import { Field, Group, Hint, Problem, SelectField, TextField } from "./fields";

const PASSWORD = "password";
const SHORT_PASSWORD = 12;

export interface SecretActions {
  add: (lock: LockKind) => void;
  change: (s: NoteSecret, label: string, patch: SecretPatch) => boolean;
  /** The hidden text as it is typed; `endTyping` makes it one undo step. */
  type: (s: NoteSecret, reveal: string) => void;
  endTyping: () => void;
  remove: (s: NoteSecret) => void;
  /** Put its place in the text, where the caret is. */
  place: (s: NoteSecret) => void;
  /** Select its place in the text. */
  find: (s: NoteSecret) => void;
  /** Open the world's player keys. */
  keys: () => void;
}

export function NoteSecrets({
  raw,
  readOnly,
  seen,
  characters,
  added,
  lookedUp,
  actions,
}: {
  raw: string;
  readOnly: boolean;
  /** Whether any campaign's players get the note. */
  seen: boolean;
  characters: readonly string[] | null;
  /** The id of the one that was just added. */
  added: string | null;
  /** The one to come in at. */
  lookedUp?: { index: number };
  actions: SecretActions;
}) {
  const secrets = noteSecrets(raw);
  if (readOnly && secrets.length === 0) return null;
  return (
    <Group title="Secrets for players">
      <Hint>
        {secrets.length === 0
          ? "Text that only one character's player can read, or that opens with a password."
          : "The player site gets these locked: no hidden text, password or character's name can be read in it. Your own files keep them as you type them."}
      </Hint>
      {secrets.length > 0 && !seen && (
        <Hint>No players get this note yet, so nobody can open them.</Hint>
      )}
      <ul className="space-y-3">
        {secrets.map((s) => (
          <li key={`${s.index} ${s.id}`}>
            <Secret
              secret={s}
              problem={secretProblem(s, secrets, characters)}
              placed={isInText(raw, s.id)}
              readOnly={readOnly}
              characters={characters}
              isNew={s.id !== "" && s.id === added}
              lookedUp={lookedUp?.index === s.index ? lookedUp : undefined}
              actions={actions}
            />
          </li>
        ))}
      </ul>
      {readOnly ? (
        <Hint>This note is from your vault, so its secrets can&apos;t be changed here.</Hint>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => actions.add("character")}>
            <Plus /> For one character
          </Button>
          <Button size="sm" variant="secondary" onClick={() => actions.add("password")}>
            <Plus /> Behind a password
          </Button>
        </div>
      )}
    </Group>
  );
}

function Secret({
  secret: s,
  problem,
  placed,
  readOnly,
  characters,
  isNew,
  lookedUp,
  actions,
}: {
  secret: NoteSecret;
  problem: string | null;
  placed: boolean;
  readOnly: boolean;
  characters: readonly string[] | null;
  isNew: boolean;
  lookedUp?: object;
  actions: SecretActions;
}) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!isNew) return;
    card.current?.scrollIntoView?.({ block: "center" });
    card.current?.querySelector<HTMLElement>("select, input")?.focus({ preventScroll: true });
  }, [isNew]);
  useEffect(() => {
    if (!lookedUp) return;
    card.current?.scrollIntoView?.({ block: "center" });
    // The card, not a field: it is there to be read.
    card.current?.focus({ preventScroll: true });
  }, [lookedUp]);
  const isCharacter = s.lock === "character";
  const title = !isCharacter
    ? "Secret behind a password"
    : s.who
      ? `Secret for ${s.who}`
      : "Secret for one character";
  const known = characters ?? [];
  const names = s.who && !known.includes(s.who) ? [s.who, ...known] : known;
  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label={title}
      className="space-y-3 rounded-md border p-3 focus:border-primary focus:outline-none"
    >
      <header className="flex items-center gap-2">
        {isCharacter ? (
          <KeyRound className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        ) : (
          <Lock className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        )}
        <h4 className="min-w-0 flex-1 truncate font-semibold">{title}</h4>
        {placed && (
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label="Show its place in the text"
            title="Show its place in the text"
            onClick={() => actions.find(s)}
          >
            <LocateFixed />
          </Button>
        )}
        {!readOnly && (
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label={`Remove: ${title}`}
            title="Remove this secret"
            onClick={() => actions.remove(s)}
          >
            <Trash2 />
          </Button>
        )}
      </header>
      {problem && <Problem>Not on the site yet. {problem}</Problem>}
      {readOnly ? (
        <p className="whitespace-pre-wrap">{s.reveal}</p>
      ) : (
        <>
          <SelectField
            label="Who can open it"
            value={isCharacter ? `for ${s.who}` : PASSWORD}
            options={[
              ...(isCharacter && !s.who ? [{ value: "for ", label: "Choose a character" }] : []),
              ...names.map((n) => ({
                value: `for ${n}`,
                label: characters && !characters.includes(n) ? `${n} (no key yet)` : n,
              })),
              { value: PASSWORD, label: "Anyone with the password" },
            ]}
            onChange={(v) =>
              actions.change(
                s,
                "Change who can open the secret",
                v === PASSWORD ? { password: "" } : { who: v.slice("for ".length) },
              )
            }
          />
          {isCharacter && characters && (characters.length === 0 || !s.who) && (
            <Hint>
              {characters.length === 0 && "No character of this world has a key yet. "}A player
              opens it with their own key.
            </Hint>
          )}
          {isCharacter && (
            <Button size="sm" variant="ghost" className="px-2" onClick={actions.keys}>
              <KeyRound /> Player keys
            </Button>
          )}
          {!isCharacter && (
            <>
              <TextField
                label="Password"
                value={s.password}
                placeholder="What a player has to type"
                onCommit={(password) =>
                  actions.change(s, "Change the password of a secret", { password })
                }
              />
              {s.password && s.password.length < SHORT_PASSWORD && (
                <Hint>
                  Capitals and spaces count. A single word can be guessed by someone who tries many:
                  a few words are safer.
                </Hint>
              )}
              <TextField
                label="Players see this before it is open"
                value={s.teaser}
                placeholder="A hint, or nothing"
                onCommit={(teaser) => actions.change(s, "Change the hint of a secret", { teaser })}
              />
            </>
          )}
          <Field label="Hidden text">
            {(id) => (
              <textarea
                id={id}
                rows={4}
                spellCheck
                value={s.reveal}
                placeholder={isCharacter ? "What only this character knows" : "What it opens"}
                className="w-full resize-y rounded-md border border-input bg-background p-2 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onChange={(e) => actions.type(s, e.target.value)}
                onBlur={actions.endTyping}
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  e.stopPropagation();
                  e.currentTarget.blur();
                }}
              />
            )}
          </Field>
          {/!?\[\[/.test(s.reveal) && (
            <Hint>Links and pictures don&apos;t work in hidden text. Players see plain words.</Hint>
          )}
        </>
      )}
      {!placed && s.id && !readOnly && (
        <div className="space-y-2">
          {isCharacter ? (
            <Hint>
              It has no place in the text, so its player finds it only on their page of secrets.
            </Hint>
          ) : (
            <Problem>It has no place in the text, so players can&apos;t find it.</Problem>
          )}
          <Button size="sm" variant="secondary" onClick={() => actions.place(s)}>
            Put it in the text
          </Button>
        </div>
      )}
    </section>
  );
}
