/** Who gets the notes of each vault folder (R-118): the part of Sync that decides, so no note needs a tick. */
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  chosenFor,
  folderKey,
  lostHidingChoices,
  vaultFolderRule,
  type FolderSees,
  type VaultFolders,
} from "@/atlas/import/vaultFolders";
import type { VaultFolder } from "../importApi";
import { Group, Hint, selectOf } from "./fields";
import { notesCount, unsureText } from "./importWords";

const SEES: Record<FolderSees, string> = {
  players: "Players",
  dm: "DM only",
  skip: "Don't read",
};
const SEES_OPTIONS = (["players", "dm", "skip"] as const).map((value) => ({
  value,
  label: SEES[value],
}));

/** The top folders with something in them that is read. */
export function foldersToRead(folders: readonly VaultFolder[], choices: VaultFolders): string[] {
  const rule = vaultFolderRule(choices);
  return folders
    .filter((f) => !isSkipped(f))
    .filter((f) => [f.name, ...f.inside].some((p) => rule(`${p}/x.md`) !== "skip"))
    .map((f) => f.name);
}

/** "Never read" leaves none of its notes. */
const isSkipped = (f: VaultFolder) => f.noteCount > 0 && f.toRead === 0;

export function VaultFolderList({
  folders,
  choices,
  unsure = [],
  lostSkips = [],
  disabled,
  onChange,
  onForgetSkip,
}: {
  folders: readonly VaultFolder[];
  choices: VaultFolders;
  /** What the last check counted as DM only because a hidden folder is gone (`ImportCheck`). */
  unsure?: readonly string[];
  /** What the last check didn't find in the vault of what is under Never read. */
  lostSkips?: readonly string[];
  disabled: boolean;
  /** Null: the folder it is in decides again. */
  onChange: (folder: string, sees: FolderSees | null) => void;
  /** Take it off the Never read list. */
  onForgetSkip: (entry: string) => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const rule = vaultFolderRule(choices);
  const inVault = folders.flatMap((f) => [f.name, ...f.all]);
  const there = new Set(inVault.map(folderKey));
  const lostHiding = lostHidingChoices(choices, inVault);
  const forget = [
    ...lostHiding.map((f) => ({ name: f, act: () => onChange(f, null) })),
    ...lostSkips.map((f) => ({ name: f, act: () => onForgetSkip(f) })),
  ];
  const lost = Object.keys(choices).filter(
    (f) => choices[f] === "players" && !there.has(folderKey(f)),
  );
  return (
    <Group title="Who gets the notes of each folder">
      <ul className="space-y-2">
        {folders.map((f) => {
          const always = f.all.filter(
            (p) => chosenFor(choices, p) !== undefined || unsure.includes(p),
          );
          // One without notes has nothing to choose, but for a picture a note shows from it.
          const listed = f.all.filter((p) => f.inside.includes(p) || always.includes(p));
          const shown = open.has(f.name) ? listed : always;
          return (
            <li key={f.name} className="space-y-1">
              <Row
                name={f.name}
                about={
                  isSkipped(f)
                    ? "Skipped: it is under Never read."
                    : `${notesCount(f.toRead)}${chosenFor(choices, f.name) === undefined ? ". You haven't chosen for this one yet." : ""}`
                }
                value={rule(`${f.name}/x.md`)}
                options={SEES_OPTIONS}
                disabled={disabled || isSkipped(f)}
                onChange={(v) => onChange(f.name, v as FolderSees)}
              />
              {shown.length > 0 && (
                <ul className="ml-4 space-y-1">
                  {shown.map((p) => (
                    <li key={p}>
                      <Row
                        name={p.slice(f.name.length + 1)}
                        label={p}
                        value={chosenFor(choices, p) ?? ""}
                        options={[
                          {
                            value: "",
                            label: unsure.includes(p)
                              ? "DM only for now"
                              : `As above: ${SEES[rule(`${parentOf(p)}/x.md`)]}`,
                          },
                          ...SEES_OPTIONS,
                        ]}
                        disabled={disabled || isSkipped(f)}
                        onChange={(v) => onChange(p, v === "" ? null : (v as FolderSees))}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {listed.length > always.length && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  aria-expanded={open.has(f.name)}
                  onClick={() => {
                    const next = new Set(open);
                    if (!next.delete(f.name)) next.add(f.name);
                    setOpen(next);
                  }}
                >
                  {open.has(f.name) ? "Fewer folders" : `Folders inside (${listed.length})`}
                  <span className="sr-only"> of {f.name}</span>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {lost.length > 0 && (
        <p className="break-words text-xs">
          Not in your vault now: {lost.join(", ")}. If you gave it another name, choose Players for
          the new one too. Until then its notes are DM only.
        </p>
      )}
      {forget.length > 0 && (
        <div className="space-y-1 rounded border border-primary/50 bg-primary/10 p-2 text-xs">
          <p className="break-words">{unsureText(lostHiding, unsure, lostSkips)}</p>
          {forget.map(({ name, act }) => (
            <Button
              key={name}
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-h-7 whitespace-normal break-words px-2 text-xs"
              disabled={disabled}
              onClick={act}
            >
              Forget {name}
            </Button>
          ))}
        </div>
      )}
      <Hint>
        A note that says itself who sees it keeps that, and so does one you chose for in the atlas.
        A new folder is DM only until you choose. One inside another goes by the folder it is in,
        unless you chose for it.
      </Hint>
    </Group>
  );
}

const parentOf = (folder: string) => folder.split("/").slice(0, -1).join("/");

function Row({
  name,
  label,
  about,
  value,
  options,
  disabled,
  onChange,
}: {
  name: string;
  /** The whole path, when `name` is only its end. */
  label?: string;
  about?: string;
  value: string;
  options: readonly { value: string; label: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1 break-words">
        <label htmlFor={id}>{name}</label>
        {about && (
          <span id={`${id}-about`} className="block text-xs text-muted-foreground">
            {about}
          </span>
        )}
      </div>
      <select
        id={id}
        aria-label={label}
        aria-describedby={about ? `${id}-about` : undefined}
        className={selectOf(label ? "w-40" : "w-28")}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
