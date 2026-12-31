/**
 * The search list as the loaded atlas has it. The list is a file of its own,
 * and offline an older one can be stored beside a newer atlas (R-88): a note
 * hidden since is left out, and what a note says is taken from the atlas. So is
 * what its pins are called, which the list itself never says.
 */
import type { SearchIndexEntry } from "@/atlas/content/loader";
import type { Entity } from "@/atlas/content/schema";
import { searchBodyText, toSearchText } from "@/atlas/search/search";

export function currentEntries(
  index: readonly SearchIndexEntry[],
  entityById: ReadonlyMap<string, Entity>,
  pinNames: (id: string) => readonly string[],
): SearchIndexEntry[] {
  return index.flatMap(({ id }) => {
    const e = entityById.get(id);
    if (!e) return [];
    const { title, type, aliases, tags, summary, dateLabel, dateValue, dateYear } = e;
    // The build's own way (`buildSearchIndex`).
    const bodyText = searchBodyText(e.body);
    const searchText = toSearchText(bodyText);
    return {
      ...{ id, title, type, aliases, tags, summary, dateLabel, dateValue, dateYear },
      ...{ bodyText, searchText, pinNames: pinNames(id) },
    };
  });
}
