/** Who gets the notes of each vault folder (R-118): the part of Sync that decides, so no note needs a tick. */
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  chosenFor,
  folderKey,
  vaultFolderRule,
  type FolderSees,
  type VaultFolders,
} from "@/atlas/import/vaultFolders";
import type { VaultFolder } from "../importApi";
import { Group, Hint, selectOf } from "./fields";
import { notesCount } from "./importWords";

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
  disabled,
  onChange,
}: {
  folders: readonly VaultFolder[];
  choices: VaultFolders;
  disabled: boolean;
  /** Null: the folder it is in decides again. */
  onChange: (folder: string, sees: FolderSees | null) => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const rule = vaultFolderRule(choices);
  const there = new Set(folders.flatMap((f) => [f.name, ...f.inside]).map(folderKey));
  const lost = Object.keys(choices).filter(
    (f) => choices[f] === "players" && !there.has(folderKey(f)),
  );
  return (
    <Group title="Who gets the notes of each folder">
      <ul className="space-y-2">
        {folders.map((f) => {
          const own = f.inside.filter((p) => chosenFor(choices, p) !== undefined);
          const shown = open.has(f.name) ? f.inside : own;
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
                          { value: "", label: `As above: ${SEES[rule(`${parentOf(p)}/x.md`)]}` },
                          ...SEES_OPTIONS,
                        ]}
                        disabled={disabled || isSkipped(f)}
                        onChange={(v) => onChange(p, v === "" ? null : (v as FolderSees))}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {f.inside.length > own.length && (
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
                  {open.has(f.name) ? "Fewer folders" : `Folders inside (${f.inside.length})`}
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
      <Hint>
        A note that says itself who sees it keeps that, and so does one you chose for in the atlas.
        A folder that is new in your vault is DM only until you choose.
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
