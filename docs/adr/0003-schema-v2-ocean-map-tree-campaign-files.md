# 0003. Schema v2: the ocean, the map tree and campaign files

Status: accepted (2026-11-08)

## Context

ADR-0002 chose to rebuild the map model. Today's source is one `world.yaml` per world
(`schemaVersion: 1`, `scripts/atlas/schemaVersion.ts`), read by `loadWorldConfig`
(`scripts/atlas/loadWorldConfig.ts`). Maps are flat; the viewer switches between them with a
`<Select>`. Fog lives in `world.yaml` (`fog:` per map, `FogOverlay` in
`src/atlas/content/schema.ts`), so there is one fog for everyone. Pins come from note frontmatter
(`atlas.placements`, 6 notes today). The build reads only `atlas.config.json`'s `defaultWorld`.

The agreed goals (`docs/GOALS.md`) need: one ocean with every world map on it, maps nested inside
maps (continent, city, dungeon), and several campaigns over the same atlas, each with its own fog
and map states. The plan's sketch is `docs/rebuild-2026-11/plan.md` section 4. This ADR fixes the source file shapes. Who sees what, per campaign, and
what each campaign's output is, are ADR-0004.

## Decision

**Three kinds of source file, all `schemaVersion: 2`:**

| File                                       | Holds                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<contentRoot>/_atlas/atlas.yaml`          | `schemaVersion`, `ocean` (width, height, sea style), `worlds` (folder ids), `campaigns` (ids), `onOcean` (each top-level map's `x`, `y`, `scale`, `rotation` on the ocean)                                                                                                                                                                           |
| `<contentRoot>/<world>/_atlas/world.yaml`  | `schemaVersion`, `world` (`id`, `name`), world-level settings carried over from v1 (calendar, credits, asset credits, import folders, water), `maps:` (each with its layers, scale, zoom range, `parent`, `frame`, `enterZoom`, and its `regions`, `routes`, `pins`, `sound` nested under it), and `notes:` (per-campaign note visibility, ADR-0004) |
| `<contentRoot>/_atlas/campaigns/<id>.yaml` | `id`, `name`, `maps:` keyed by map id: `state` (`unknown`, `fogged`, `open`) and, when fogged, `reveals`, `conceals`, `featherPx`; `notes:` (`vault` or `hidden`, missing means `hidden`, ADR-0004)                                                                                                                                                  |

Every campaign in `atlas.yaml` `campaigns` has a file, and every campaign file is listed there: a
campaign file that isn't listed, or a listed campaign with no file, fails the build naming the file.

**The map tree.**

- A map with no `parent` is a top-level map and sits on the ocean; it must appear in `atlas.yaml`
  `onOcean` exactly once, or the build fails naming it (the new editor's Add map always places a
  map, and a missing map is easier to find as an error than as a silent gap).
- A map with a `parent` sits inside it. `frame` (`x`, `y`, `width`, `height`, `rotation`) is in the
  parent's pixel space. `enterZoom` is the parent zoom at which the viewer enters the child.
  `nameSide` (optional, R-128: `above`, `below`, `left`, `right`) puts the child's name
  at that side of it, as the parent lies; without it the name is over the middle.
- Map ids are unique across every world (the ocean and the campaign files name maps by id alone).
  A `parent` must be a map of the same world (a place drawn on two worlds, such as a portal city,
  can later be a pin that links to a map). An unknown parent, a cycle or a duplicate id fails
  the build.
- Coordinates stay local to each map (`[x, y]`, top-left origin, `docs/CODEBASE_MAP.md`
  invariant 3). Each map keeps its own scale and zoom range.

**Items live under their map.** v2 has no top-level `regions:`, `routes:` or `fog:`. Pins move from
frontmatter into `maps[].pins` (`note`, `x`, `y`, `visibility`). In a v2 world, a note that still
carries `atlas.placements` fails the build (the v2 test world has none; the migration moves them;
after cutover Sync strips them).

**Fog leaves `world.yaml`.** Fog and map state are per campaign, in the campaign file only. A map not
listed in a campaign file is `unknown` to that campaign.

**Map images live outside `public/`.** v2 source map images go in `<contentRoot>/<world>/_atlas/images/`
(as `ux-flows.md` says), not `public/atlas/assets/maps/`: everything in `public/` is copied into
every site build, so only images outside it let each campaign's build copy (and fog) just what
that campaign may see. `content-next/` uses this from the start; real content moves at cutover.

**Visibility values** on maps and items are either one value (every campaign) or a map of campaign
id to value (`{ main: player, sandbox: rumor }`). A key that is not a listed campaign fails the
build, so a typo can't silently hide an item in the real campaign. What the values mean is
ADR-0004.

**Versions.** v1 is a content root with no `atlas.yaml` whose `world.yaml` has no `schemaVersion`
or `1`. v2 is `atlas.yaml` plus world files, all `schemaVersion: 2`. Any mix (an `atlas.yaml` next to
a v1 `world.yaml`, or a v2 `world.yaml` with no `atlas.yaml`) fails the build. v1 loads into the
same in-memory model as one world, one campaign `main`, every map `open` unless its v1 fog is
enabled (then `fogged`), so today's site builds unchanged. The v1 path is deleted at retire.

**Output shape.** A v2 player `atlas.json` adds, and only adds: `ocean` (size, sea, the top-level
placements of maps that ship), and per map `parent`, `frame`, `enterZoom`. The v1 output gains
nothing. `worlds` and `ocean` list only worlds that ship to the campaign: a world with no map that
ships there is left out, and its id and name are guarded (ADR-0004, rule 5).

_Addendum, 2026-11-11 (R-32), accepted by Isak 2026-12-23:_ a v2 player `atlas.json` also
emits per map `zoom` (`{ min, max }`, the authored range from `world.yaml`), which the viewer's
zoom handoff needs; the v1 output still gains nothing.

**Where the v2 test world lives.** `content-next/`, its own content root with its own config
(`atlas.next.config.json`, read through `build-atlas.ts --config`), built by its own commands into
a gitignored dir outside `public/`, never published, until cutover. It is committed: its content
is made up for testing (no real lore, no real names), so the fixture tests run on the same files
in CI and on every computer. The repo is public until phase H (ADR-0002), so `content-next/` must
stay invented.

## Options rejected

- **One file per map.** Easier merges, but the parent/child checks and the ocean placement would
  span many files; one `world.yaml` per world keeps the tree readable in one place.
- **Fog in `world.yaml`, keyed by campaign.** Puts every campaign's progress in the world file, and
  a new campaign would edit the world. Campaign files keep a campaign's state in one place.
- **A seamless canvas below the world level** (cities on the same canvas as continents). A tiling
  engine; `docs/GOALS.md` "Not now". (Changed 2026-12-25: ADR-0010 does it without tiles.)
- **Global coordinates.** Breaks every existing coordinate and the per-map scale.

## Consequences

- `scripts/atlas/schemaVersion.ts` learns v2; `CURRENT_ATLAS_SCHEMA_VERSION` becomes 2 only for the
  v2 path, and v1 keeps loading without a migration step (the migration is a separate script,
  `atlas:migrate-v2`, run at cutover).
- The builder, the scans and Sync must loop over worlds and campaigns; `cfg.defaultWorld` and
  `worlds[0]` go (R-13, R-14; viewer phases later).
- `schemas/world.schema.json` (editor autocompletion) describes v1 only until a follow-up adds v2
  schemas.
- The tickets: R-10 (types), R-12 (loader), R-13 (build), R-16 (test world), R-20 (migration).

## Addendum: Pin label and style

Status: accepted (2026-12-23); made provisionally by the migration builder on 2026-12-03.

v1 pins (`atlas.placements` in a note) carry an optional `label` and a `pin` style block
(`preset`, `color`, `icon`, `shape`, `labelMode`, `labelMinZoom`, `priority`), and the live site
ships both. The first v2 schema had neither, so the migration refused (or, with
`--allow-drop-pin-style`, dropped) them. Decision: keep them.

- A v2 pin in `world.yaml` takes `label` (a string) and `pin` (v1's `PinPlacementStyle`) beside
  `note`, `x`, `y`, `visibility`. Both are optional. The reader is strict: an unknown key in `pin`,
  a `shape` or `labelMode` outside v1's lists, or a `priority` outside 0..10 is an error naming
  the path.
- The build ships them as v1 does: the placement's `label` is the pin's label with any DM block
  (`%%...%%`, an inline DM callout) stripped in a player build, or the note's title when there is
  no label or nothing is left after stripping; `pin` is copied as written.
- `atlas:migrate-v2` carries both up and back down; `--allow-drop-pin-style` is gone.
- Not covered: the campaign isolation scan's must-not-ship list holds a hidden pin's note id, not
  its label, so a hidden pin's custom label isn't a sentinel. The pin itself (and so its label)
  doesn't ship; a label text that matches nothing else isn't scanned for.

## Addendum: A note's picture in `world.yaml`

Status: accepted (2026-12-25); made provisionally by R-63 on 2026-12-23.

A `notes:` entry takes an optional `picture`: a PNG, JPEG or WebP file in the world's `_atlas/images/`
(`images/x.png`). The build puts it before the note's own pictures. The editor can't write a note that
Sync brought from the vault, so this is how such a note, a monument above all, gets a picture. It
ships only where the note ships, under the rules for note pictures (R-61).

## Addendum: A picture's name in `world.yaml`

Status: accepted (2026-12-25); made provisionally by R-71 on 2026-12-23.

A map's layer takes an optional `name`: what the DM calls the picture in the editor. No build puts it
in any output, for players or for the DM. `atlas:migrate-v2` drops it on the way down, as v1 has no
such field.

## Addendum: Pins that open a map

Status: proposed (2026-12-24), made provisionally by R-83. It is the "pin that links to a map" the
decision above left for later.

A v2 pin takes an optional `opensMap`: the id of another map, in any world of the atlas. In the player
view one click, tap or Enter on the pin goes to that map, with the pin's note beside it.

- An unknown map, or the map the pin is on, fails the load, as an unknown `parent` does. Deleting a map
  in the editor takes the link off the pins that opened it.
- The build ships it as `opensMapId` on the placement, and only when that map is in the same output.
  The map's own rules decide (visibility, found or not, its frame, its parents, fog); a link never
  shows a map or finds it.
- When the map doesn't ship, the pin ships as if it never had a link. No warning, count or empty field
  says otherwise: the output is byte for byte the one without the link
  (`src/test/build/pin-opens-map.test.ts`). The editor tells the DM, in the pin's settings.
- The isolation scan checks that every `opensMapId` is a map of the output and is not a must-not-ship
  id (exit 23).
- `atlas:migrate-v2` drops it on the way down with a warning: v1 pins can't open a map.

## History

- 2026-11-08: proposed with five open questions; Isak accepted every recommendation the same day,
  and they are folded into the text above: a top-level map missing from `onOcean` fails the build
  (question 1); a parent must be in the same world (2); v2 map images live in
  `<world>/_atlas/images/` (3); an unlisted campaign file or a listed campaign with no file fails
  the build (4); `content-next/` is committed, replacing his round-2 "local only" (9). Questions
  5-8 are in ADR-0004.
- 2026-12-03: addendum "Pin label and style" proposed (pins keep `label` and `pin` in v2).
- 2026-12-23: Isak accepted that addendum and the zoom range one.
- 2026-12-23: addendum "A note's picture in `world.yaml`" proposed (R-63).
- 2026-12-23: addendum "A picture's name in `world.yaml`" proposed (R-71).
- 2026-12-24: addendum "Pins that open a map" proposed (R-83).
- 2026-12-25: Isak accepted the addenda "A note's picture" and "A picture's name" (R-117, question 5).
