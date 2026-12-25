/** Under the Fog panel's clash message: "Hide the note too", or what to do instead (R-119). */
import { Fragment, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { hideChoices, stillWritten, type HideChoice } from "../model/hideToo";
import { Hint } from "./fields";

/** `null`: a button is enough. `unread`: a note couldn't be read, so it isn't known. */
type Found = { word: string; where: string } | null | "unread";

export function HideNoteToo({
  set,
  notes,
  campaign,
  read,
  onHide,
}: {
  set: SourceSet;
  notes: readonly EditorNote[];
  campaign: string;
  read: (path: string) => Promise<string>;
  onHide: (note: EditorNote) => void;
}) {
  const choices = useMemo(() => hideChoices(set, notes, campaign), [set, notes, campaign]);
  const [found, setFound] = useState<{ for: HideChoice[]; all: Found[] }>();
  // The first one serves: it asks the store, which stays.
  const [reading] = useState(() => read);
  useEffect(() => {
    let live = true;
    const texts = new Map<string, Promise<string>>();
    const text = (n: EditorNote) => {
      // An unreadable note reaches no player.
      if (n.unreadable) return Promise.resolve("");
      const known = texts.get(n.path) ?? reading(n.path);
      texts.set(n.path, known);
      return known;
    };
    const look = async (c: HideChoice): Promise<Found> => {
      if (!c.after) return null;
      try {
        return await stillWritten(c.after, notes, campaign, c.words, text);
      } catch {
        return "unread";
      }
    };
    void (async () => {
      const all: Found[] = [];
      for (const c of choices) all.push(await look(c));
      if (live) setFound({ for: choices, all });
    })();
    return () => {
      live = false;
    };
  }, [choices, notes, campaign, reading]);

  if (choices.length === 0) return null;
  if (found?.for !== choices) return <Hint>Checking whether hiding a note is enough…</Hint>;

  return (
    <>
      {choices.map((c, i) => {
        const f = found.all[i];
        const which = choices.length > 1 ? `"${c.name}": ` : "";
        if (!c.note) {
          return (
            <Hint key={c.name}>
              {which}There is no one note to hide here. Rename one of the two, or show both.
            </Hint>
          );
        }
        const title = `"${c.note.title}"`;
        if (!c.after) {
          return (
            <Hint key={c.name}>
              {which}Hiding the note {title} would not be enough: players would still get something
              with one of its names. Rename one of the two.
            </Hint>
          );
        }
        if (f === "unread") {
          return (
            <Hint key={c.name}>
              {which}Not every note could be read, so there is no button. Set the note {title} to DM
              only in its own panel, then check with Publish.
            </Hint>
          );
        }
        if (f) {
          return (
            <Hint key={c.name}>
              {which}Hiding the note {title} would not be enough: players would still read "{f.word}
              " in {f.where}. Take it out there first, or rename one of the two.
            </Hint>
          );
        }
        const note = c.note;
        return (
          <Fragment key={c.name}>
            <Button size="sm" className="w-full" onClick={() => onHide(note)}>
              Hide the note too{choices.length > 1 && `: ${note.title}`}
            </Button>
            {c.also.length > 0 && (
              <Hint>
                {which}Hiding the note {title} also hides from these players: {c.also.join(", ")}.
              </Hint>
            )}
          </Fragment>
        );
      })}
    </>
  );
}
