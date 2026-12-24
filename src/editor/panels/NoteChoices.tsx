/** Type, who sees it and folder of a note that comes in (R-65): Paste notes and Sync. */
import { KNOWN_ENTITY_TYPES } from "@/atlas/content/entityCategory";
import type { ImportLine, NoteChoice } from "@/atlas/sync/importLine";
import { SelectField } from "./fields";

export function NoteChoices({
  line,
  choice,
  folders,
  isNew,
  onChange,
}: {
  /** What the server says now; undefined until it has. */
  line: ImportLine | undefined;
  /** What the DM chose. */
  choice: NoteChoice;
  folders: readonly string[];
  /** An update keeps its file and who sees it. */
  isNew: boolean;
  onChange: (patch: NoteChoice) => void;
}) {
  const type = choice.type ?? line?.type;
  const visibility = choice.visibility ?? line?.visibility;
  const folder = line?.path.split("/")[1] ?? choice.folder ?? "";
  return (
    <>
      <SelectField
        label="Type"
        value={type ?? ""}
        options={typeOptions(type)}
        onChange={(t) => onChange({ type: t })}
      />
      {isNew && (
        <>
          <SelectField
            label="Who sees it"
            value={visibility ?? "dm"}
            options={visibilityOptions(visibility)}
            onChange={(v) => onChange({ visibility: v })}
          />
          <SelectField
            label="Folder"
            value={folder}
            options={[...new Set([...folders, ...(folder ? [folder] : [])])].map((f) => ({
              value: f,
              label: f,
            }))}
            onChange={(f) => onChange({ folder: f })}
          />
        </>
      )}
    </>
  );
}

const typeOptions = (now: string | undefined) =>
  [...new Set([...(now ? [now] : []), "lore", ...KNOWN_ENTITY_TYPES])]
    .sort()
    .map((t) => ({ value: t, label: t.replace(/_/g, " ") }));

const visibilityOptions = (now: string | undefined) => [
  { value: "dm", label: "DM only" },
  { value: "player", label: "Players" },
  { value: "rumor", label: "Players, as a rumour" },
  ...(now === "hidden" ? [{ value: "hidden", label: "DM only (hidden)" }] : []),
];
