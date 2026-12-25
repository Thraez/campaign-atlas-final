/**
 * The names of something hidden that a shown `%%` part says to its players (R-118): those the build
 * and its checks stop on.
 */
import { useEffect, useMemo, useState } from "react";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../scripts/atlas/devRoutes";
import { secretNames, textSearch } from "../../scripts/atlas/secretSearch";
import { call, type EditorNote } from "./api";
import { partAsRead } from "./model/noteLinks";
import { sees, type NoteView } from "./panels/noteUi";

export type SaysHidden = (note: EditorNote, part: string) => string[];

/** `wanted`: some part is shown. The server reads the whole atlas for it. */
export function useHiddenNames(view: NoteView, wanted: boolean): SaysHidden {
  const { notes, set } = view;
  /** Of notes the editor doesn't list, by campaign. */
  const [outside, setOutside] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (!wanted) return;
    let left = false;
    void call<{ names?: Record<string, string[]> }>(PATHS.hiddenNames)
      .then(({ names }) => !left && setOutside(names ?? {}))
      // The names of the atlas's own notes are still looked for, and Publish says what is wrong.
      .catch(() => undefined);
    return () => {
      left = true;
    };
  }, [wanted, notes.length]);
  return useMemo(() => {
    const byCampaign = new Map<string, (note: EditorNote, part: string) => string[]>();
    const searchFor = (campaign: string) => {
      const known = byCampaign.get(campaign);
      if (known) return known;
      const more = outside[campaign] ?? [];
      const others = [...set.campaigns.values()].filter((c) => c.id !== campaign);
      const find = textSearch(
        secretNames(
          [...view.verdictsFor(campaign).mustNotShip, ...others.map((c) => c.name), ...more],
          "",
        ),
      );
      const read = partAsRead(notes, (n) => !sees(view, campaign, n.id), more);
      const search = (note: EditorNote, part: string) =>
        find(read(note, part), "text").map((s) => s.name);
      byCampaign.set(campaign, search);
      return search;
    };
    return (note, part) => [
      ...new Set(
        set.atlas.campaigns
          .filter((c) => sees(view, c, note.id))
          .flatMap((c) => searchFor(c)(note, part)),
      ),
    ];
  }, [view, notes, set, outside]);
}
