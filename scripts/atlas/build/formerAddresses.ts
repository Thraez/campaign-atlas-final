/**
 * Build stage (R-107): each note and map that ships gets the marks of its former ids
 * (`src/atlas/formerAddress.ts`), so a link from before a rename still opens it.
 *
 * Left out, with a warning: a former id that
 *   - is the id of a note or map of today, hidden ones too: that one keeps its address;
 *   - two notes or maps claim: nothing says which was meant;
 *   - is the name or id of something these players may not see: opening another note for it
 *     would answer a guess.
 */
import { slugify } from "../../../src/atlas/content/slugify";
import { normalizeName, type MustNotShip } from "../../../src/atlas/content/resolveCampaign";
import type { AtlasModel, ModelNote } from "../../../src/atlas/content/atlasModel";
import type { AtlasProject, ExcludedNoteName } from "../../../src/atlas/content/schema";
import { formerIdsOf, formerMark, type AddressKind } from "../../../src/atlas/formerAddress";

export interface FormerSources {
  model: AtlasModel;
  notes: readonly ModelNote[];
  /** Folder-excluded notes, known by name only. */
  excluded: readonly ExcludedNoteName[];
  /** What this campaign's players may not see; null in a DM build. */
  hidden: Pick<MustNotShip, "ids" | "names"> | null;
}

interface Owner {
  id: string;
  former: string[];
}

export async function withFormerAddresses(
  project: AtlasProject,
  { model, notes, excluded, hidden }: FormerSources,
): Promise<{ project: AtlasProject; warnings: string[] }> {
  const warnings: string[] = [];
  const campaign = project.campaign?.id ?? "";
  const hiddenNames = new Set(
    (hidden
      ? [
          ...hidden.ids,
          ...hidden.names,
          ...excluded.flatMap((n) => [n.title, ...(n.aliases ?? [])]),
        ]
      : []
    ).flatMap((n) => [normalizeName(n), slugify(n)]),
  );

  async function marked<T extends { id: string }>(
    kind: AddressKind,
    shipped: T[],
    owners: readonly Owner[],
    living: ReadonlySet<string>,
  ): Promise<T[]> {
    if (!owners.some((o) => o.former.length > 0)) return shipped;
    const what = kind === "map" ? "map" : "note";
    const claims = new Map<string, Set<string>>();
    for (const o of owners) {
      for (const f of o.former) {
        const key = normalizeName(f);
        claims.set(key, (claims.get(key) ?? new Set()).add(o.id));
      }
    }
    const byId = new Map(owners.map((o) => [o.id, o.former]));
    return Promise.all(
      shipped.map(async (item) => {
        const former: string[] = [];
        for (const f of byId.get(item.id) ?? []) {
          const key = normalizeName(f);
          if (key === normalizeName(item.id)) continue;
          const why = living.has(key)
            ? `a ${what} has that id now`
            : claims.get(key)!.size > 1
              ? `more than one ${what} says it had that id`
              : hiddenNames.has(key) || hiddenNames.has(slugify(f))
                ? "something these players may not see has that name"
                : null;
          if (why)
            warnings.push(
              `${what} "${item.id}": links to its former id "${f}" don't open it: ${why}`,
            );
          else former.push(await formerMark(kind, f, campaign));
        }
        return former.length > 0 ? { ...item, former: former.sort() } : item;
      }),
    );
  }

  const allMaps = model.worlds.flatMap((w) => w.maps);
  const ids = (xs: readonly { id: string }[]) => new Set(xs.map((x) => normalizeName(x.id)));
  const maps = await marked(
    "map",
    project.maps,
    allMaps.map((m) => ({ id: m.id, former: m.formerIds ?? [] })),
    ids(allMaps),
  );
  const entities = await marked(
    "entity",
    project.entities,
    notes.map(({ note }) => ({ id: note.id, former: formerIdsOf(note.atlas) })),
    ids([...notes.map((n) => n.note), ...excluded]),
  );
  return { project: { ...project, maps, entities }, warnings };
}
