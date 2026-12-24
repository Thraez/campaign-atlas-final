/**
 * Who sees a note, one line per campaign (R-63): the `notes:` entry in the
 * world's file. It can only hide what the note itself shows.
 */
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import type { EntityVisibility } from "@/atlas/content/schema";
import { isPlayerVisible } from "@/atlas/content/visibility";
import type { EditorNote } from "../api";
import {
  isStale,
  noteChoice,
  noteOverride,
  renewNoteEntry,
  setNoteSeen,
} from "../model/noteCommands";
import { Group, Hint, Problem, SELECT } from "./fields";
import { StillFoundNote } from "./SearchOnly";
import { campaignName, type NoteActions, type NoteView } from "./noteUi";

const OWN: Record<string, string> = {
  player: "Players",
  rumor: "Players, as a rumour",
  dm: "DM only",
  hidden: "DM only",
};
const ownName = (v: string | undefined) => (v && OWN[v]) || "not written down";

export function WhoSeesNote({
  note,
  view,
  run,
  children,
}: {
  note: EditorNote;
  view: NoteView;
  run: NoteActions["run"];
  /** The note's own setting, where it can be changed. */
  children?: ReactNode;
}) {
  const { set } = view;
  const entry = noteOverride(set, note);
  const stale = !note.secret && isStale(entry, note.visibility);
  const choice = (c: string): EntityVisibility =>
    stale ? visibilityFor(entry?.visibility, c) : noteChoice(set, note, c);
  const clashes = new Map<string, string[]>();
  for (const c of set.atlas.campaigns) {
    for (const x of view.verdictsFor(c).collisions) {
      if (x.hidden.kind === "note" && x.hidden.id === note.id) {
        clashes.set(x.name, [...(clashes.get(x.name) ?? []), campaignName(set, c)]);
      }
    }
  }
  return (
    <Group title="Who sees the note">
      {children}
      {note.secret && (
        <Hint>
          {children
            ? "Set it to Players, then choose here which campaigns see it."
            : note.synced
              ? "The note itself is DM only, so no campaign can show it. Change that in Obsidian, then Sync."
              : "The note itself is DM only, so no campaign can show it. Open the note to change that."}
        </Hint>
      )}
      {stale && (
        <>
          <Problem>
            These choices were made when the note itself was set to {ownName(entry?.basedOn)}. It is
            set to {ownName(note.visibility)} now, so every campaign hides it until you confirm
            them.
          </Problem>
          <Button
            size="sm"
            variant="secondary"
            className="w-full"
            onClick={() => run("Confirm who sees the note", renewNoteEntry(note))}
          >
            Use these choices again
          </Button>
        </>
      )}
      {!note.secret && (
        <ul className="space-y-2">
          {set.atlas.campaigns.map((c) => {
            const name = campaignName(set, c);
            const shown = isPlayerVisible(choice(c));
            const why = view.verdictsFor(c).note(note.id);
            const hide = () => run("Change who sees the note", setNoteSeen(note, c, false));
            return (
              <li key={c} className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <select
                    aria-label={`${name}: who sees the note`}
                    className={`${SELECT} max-w-32`}
                    disabled={stale}
                    value={shown ? "player" : "dm"}
                    onChange={(e) =>
                      run(
                        "Change who sees the note",
                        setNoteSeen(note, c, e.target.value === "player"),
                      )
                    }
                  >
                    <option value="player">Players</option>
                    <option value="dm">DM only</option>
                  </select>
                </div>
                {why && !stale && shown && (
                  <p className="text-xs text-primary">Still hidden. {why}</p>
                )}
                {shown && !stale && view.verdictsFor(c).searchOnly(note.id) && (
                  <StillFoundNote campaign={name} onHide={hide} />
                )}
                {why && !stale && !shown && !entry && <Hint>{why}</Hint>}
              </li>
            );
          })}
        </ul>
      )}
      {!note.secret && (
        <Hint>
          A campaign can hide a note from its players. It can never show more than the note itself
          allows.
        </Hint>
      )}
      {[...clashes].map(([name, campaigns]) => (
        <Problem key={name}>
          Players of {campaigns.join(" and ")} see something else called &quot;{name}&quot;.
          Publishing stops while this note is hidden from them: show them the note, or rename one of
          the two.
        </Problem>
      ))}
    </Group>
  );
}
