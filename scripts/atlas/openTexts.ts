/**
 * What a campaign's players may read outside the text of a note (R-118): a hidden line that says the
 * same is no leak. Read from the content folder and the resolver, never from what was built, or a
 * real leak would excuse itself. A field that is left out here can only stop a publish; one that
 * players don't get would hide a leak, so add only what the player projection ships. The credits of
 * pictures are left out: they ship only with a picture that does.
 */
import type { AtlasModel } from "../../src/atlas/content/atlasModel";
import { stripDmBlocks } from "../../src/atlas/content/dmMarkup";
import type { Note } from "../../src/atlas/content/readNote";
import type { CampaignResolution } from "../../src/atlas/content/resolveCampaign";
import type { WorldCalendar } from "../../src/atlas/content/schema";
import { isPlayerVisible } from "../../src/atlas/content/visibility";
import { parseAtlasDate } from "./calendarDate";
import { parseNoteFields } from "./parseFrontmatter";

type Texts = (string | undefined)[];

/** The properties of a note that players get. `ships`: whether they get the note with this id. */
export function openProperties(
  note: Note,
  ships: (id: string) => boolean,
  calendar?: WorldCalendar,
): Texts {
  const { atlas } = parseNoteFields(note);
  const { known_for, visible_traits = [], rumors = [] } = atlas.profile?.player ?? {};
  const ties = (atlas.relationships ?? []).filter(
    (r) => isPlayerVisible(r.visibility) && ships(r.entity),
  );
  return [
    note.id,
    note.title,
    atlas.type,
    atlas.summary,
    atlas.race,
    atlas.canon,
    atlas.credit,
    // As the build has it: the date as written ships only beside a `dateValue`.
    parseAtlasDate(atlas.date, calendar)?.label ??
      (atlas.dateValue === undefined ? undefined : atlas.date),
    ...(atlas.aliases ?? []),
    ...(atlas.tags ?? []),
    // A picture of the atlas ships under another name.
    ...(atlas.images ?? []).filter((src) => /^https?:/i.test(src)),
    known_for,
    ...visible_traits,
    ...rumors,
    ...ties.flatMap((r) => [r.type, r.label, r.description]),
    // Only one with a password has a teaser. It ships when there is something to open.
    ...(atlas.secrets ?? []).flatMap((s) => {
      const { text, unbalanced } = stripDmBlocks(s.reveal);
      return text.trim() === "" || unbalanced ? [] : [s.teaser];
    }),
  ];
}

/** The ids whose every verdict says that it ships: two things with one id may not excuse each other. */
function shipped<V extends { ships: boolean }>(verdicts: readonly V[], key: (v: V) => string) {
  const hidden = new Set(verdicts.filter((v) => !v.ships).map(key));
  const all = new Set(verdicts.map(key));
  return (k: string) => all.has(k) && !hidden.has(k);
}

/** The names and labels of the worlds, maps, areas, routes and pins that players get. */
export function openMapTexts(model: AtlasModel, r: CampaignResolution): Texts {
  const world = shipped(r.worlds, (v) => v.id);
  const map = shipped(r.maps, (v) => v.id);
  const area = shipped(r.regions, (v) => `${v.map}\0${v.id}`);
  const route = shipped(r.routes, (v) => `${v.map}\0${v.id}`);
  const pin = shipped(r.pins, (v) => `${v.map}\0${v.index}`);
  return [
    ...model.campaigns.filter((c) => c.id === r.campaign).flatMap((c) => [c.id, c.name]),
    ...model.worlds
      .filter((w) => world(w.world.id))
      .flatMap((w) => [
        w.world.id,
        w.world.name,
        w.calendar?.name,
        w.calendar?.epochName,
        ...(w.calendar?.months ?? []).map((m) => m.name),
        ...w.maps
          .filter((m) => map(m.id))
          .flatMap((m) => [
            ...[
              m,
              ...(m.regions ?? []).filter((a) => area(`${m.id}\0${a.id}`)),
              ...(m.routes ?? []).filter((a) => route(`${m.id}\0${a.id}`)),
            ].flatMap((x) => [x.id, x.name]),
            ...(m.pins ?? []).flatMap((p, i) => (pin(`${m.id}\0${i}`) ? [p.label] : [])),
          ]),
      ]),
  ];
}
