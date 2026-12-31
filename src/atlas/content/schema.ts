// AstrathDeeprealm Atlas — content schema (US-0001)
// Entities and placements are SEPARATE objects. A wiki entry is the primary
// object; a pin is only a placement of an entity on a map.
import type { CampaignFileV2 } from "./schemaV2";

/** A campaign as its player output names it (ADR-0004 question 8). */
export interface AtlasCampaign {
  id: string;
  name: string;
}

export type EntityVisibility = "player" | "dm" | "hidden" | "rumor";
export type CanonStatus = "canon" | "draft" | "rumor" | "deprecated" | "archived";

export interface AtlasProject {
  version: string;
  /**
   * world.yaml schema version this atlas was built against. Mirrors
   * `CURRENT_ATLAS_SCHEMA_VERSION` from scripts/atlas/schemaVersion.ts at
   * build time so player runtimes can detect incompatible artifacts.
   */
  schemaVersion?: number;
  publishedAt: string; // ISO timestamp
  changelog?: string;
  worlds: World[];
  /** Schema v2 only (ADR-0003): the ocean and the top-level maps on it that ship. */
  ocean?: AtlasOcean;
  /**
   * Schema v2 player builds only (ADR-0004 question 8): the one campaign this
   * output is, its own id and name. No other campaign is named in it.
   */
  campaign?: AtlasCampaign;
  /**
   * Schema v2 DM builds only: every campaign, as its file says. Never in a
   * player build (the DM build is never published).
   */
  campaigns?: CampaignFileV2[];
  maps: MapDocument[];
  entities: Entity[];
  placements: MapPlacement[];
  assets: AssetRef[];
  calendar?: WorldCalendar;
  /** DM builds only: it says what is hidden. */
  buildReport?: BuildReport;
}

// In-world calendar for the timeline. Months sum to the year length.
export interface CalendarMonth {
  name: string;
  days: number;
}

export interface WorldCalendar {
  name?: string;
  epochName?: string;          // e.g. "After Sundering" -> rendered as "1247 AS"
  daysPerWeek?: number;
  months: CalendarMonth[];
}

export interface ImportFolderConfig {
  /** Maps entity `atlas.type` value → destination folder name (single safe path segment). */
  folders: Record<string, string>;
  /** Destination folder for unknown/typeless entities. */
  defaultFolder: string;
}

export interface CreditsConfig {
  badges?: boolean; // default true — show corner credit badge on entity images
  page?: boolean;   // default true — publish the /atlas/credits aggregate page
}

/** One asset's credit entry in the world-level registry. `enabled` is the
 *  per-asset on/off toggle, kept separate from the text so a DM can hide a
 *  badge without losing the attribution. A disabled or empty credit is never
 *  emitted into the player build. */
export interface AssetCredit {
  credit: string;
  enabled: boolean;
}

export interface World {
  id: string;
  name: string;
  defaultMapId?: string;
  importFolders?: ImportFolderConfig; // present in DM builds only; absent in player builds
  credits?: CreditsConfig;            // both default true when absent
  /** Per-asset credit registry keyed by asset src path (entity images AND map
   *  layer images). Only ENABLED, non-empty entries are emitted to the player
   *  build. Authored via the editor's Asset Manager. */
  assetCredits?: Record<string, AssetCredit>;
  /** Schema v2 with several worlds only: the world's own calendar (`AtlasProject.calendar` is the first world's). */
  calendar?: WorldCalendar;
}

export interface MapDocument {
  id: string;
  worldId: string;
  name: string;
  width: number;
  height: number;
  layers: MapLayer[];
  regions?: Region[];
  routes?: Route[];
  fog?: FogOverlay;
  scale?: MapScale;
  grid?: GridOverlay;
  /** Player builds: the colour of the sea round this map's blended pictures (R-122). */
  tint?: SeaTint;
  oceanColor?: string;
  water?: WaterConfig;
  soundscape?: SoundscapeConfig;
  wrapX?: boolean;
  /** Schema v2 only: the map this one sits inside. Absent on a top-level map. */
  parent?: string;
  /** Marks of the ids it had before, never the ids (`src/atlas/formerAddress.ts`). */
  former?: string[];
  /** Schema v2 only: where this map sits on its parent, in the parent's pixel space. */
  frame?: MapFrame;
  /** Schema v2 only: the parent zoom at which the viewer enters this map. */
  enterZoom?: number;
  /** Schema v2 only: the side of this map its name stands at on its parent. Absent: over its middle. */
  nameSide?: NameSide;
  /** Schema v2 only: the map's authored zoom range (Leaflet zoom: log2 of screen px per map px). */
  zoom?: MapZoomRange;
}

export const NAME_SIDES = ["above", "below", "left", "right"] as const;
export type NameSide = (typeof NAME_SIDES)[number];

/** A map's zoom range (schema v2, ADR-0003); `min <= max`. */
export interface MapZoomRange {
  min: number;
  max: number;
}

/** A child map's rectangle on its parent (schema v2, ADR-0003). */
export interface MapFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** A top-level map's place on the ocean (schema v2, `atlas.yaml` `onOcean`). */
export interface OceanPlacement {
  map: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

/** What plays wherever no map's own sound does (R-123). */
export interface OceanSound {
  /** DM builds: the world whose folder holds the file. */
  world?: string;
  bed: SoundBed;
}

/** The ocean in a schema v2 atlas: its size and sea, and the placements of top-level maps that ship. */
export interface AtlasOcean {
  width: number;
  height: number;
  sea: string;
  /** The sea far from every map, when it isn't the style's own (R-122). */
  color?: string;
  /** Player builds: `color` is the mean of the maps' own sea, not the DM's choice. */
  colorFromMaps?: true;
  tint?: SeaTint;
  sound?: OceanSound;
  onOcean: OceanPlacement[];
}

/**
 * Player builds: the sea's colour round the blended maps (R-122), one small
 * picture laid under them, in the canvas's own pixels. Clear where the sea has
 * its base colour, so it may reach past the canvas.
 */
export interface SeaTint {
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Engine 2: the grain of the water, a small picture that repeats. The page then draws no waves. */
  grain?: {
    src: string;
    /** The side of the square it fills, in the canvas's own pixels. The page halves and doubles it with the zoom. */
    size: number;
  };
}

export interface WaterConfig {
  enabled?: boolean;    // default true
  intensity?: number;   // 0..1, default 0.35 (gentle)
  speed?: number;       // 0..1, default 0.3 (slow)
  crestColor?: string;  // hex; default derived from oceanColor
}

/** One looping ambient bed. Two files so Safari (no Ogg) has a fallback. */
export interface SoundBed {
  /** Path under atlas/assets/audio/ (primary, e.g. .ogg). */
  src: string;
  /** Optional Safari-friendly twin (.mp3/.aac). */
  srcFallback?: string;
  /** Per-bed loudness, 0..1, default 0.7. */
  gain?: number;
}

/** A place that makes sound. Either borrows a region's shape (regionId) or
 *  carries its own polygon (points). Exactly one bed; zoom layering is by
 *  nesting smaller areas, not by multiple beds. */
export interface SoundArea {
  id: string;
  /** Ride-on: borrow this region's points + visibility. */
  regionId?: string;
  /** Sound-only zone: own polygon (used when regionId is absent). */
  points?: Point[];
  /** Sound-only zones only; ride-on areas inherit the region's visibility. */
  visibility?: EntityVisibility;
  /** Optional label (editor + credits). DM-strippable; never required to ship. */
  name?: string;
  bed: SoundBed;
}

/** Per-map soundscape config (sibling of `water`). */
export interface SoundscapeConfig {
  /** default true. false ⇒ no AudioContext, no control for this map. */
  enabled?: boolean;
  /** Overall loudness, 0..1, default 0.6. */
  masterGain?: number;
  areas?: SoundArea[];
}

export interface MapScale {
  unitsPerPixel: number;        // e.g. 0.05 means 1 px = 0.05 miles
  unitLabel: string;            // "mi" | "km" | "leagues" | ...
}

export type GridKind = "square" | "hex";

export interface GridOverlay {
  kind: GridKind;
  size: number;                 // cell size in map pixels
  color?: string;               // CSS color, default rgba(255,255,255,0.08)
  enabled?: boolean;            // default true
}

export type RouteMode = "foot" | "horse" | "ship" | "cart" | "fly" | "custom";

export interface Route {
  id: string;
  mapId: string;
  name: string;
  mode?: RouteMode;
  speed?: number;               // units per hour (uses MapScale unitLabel)
  color?: string;
  weight?: number;              // px stroke
  dashed?: boolean;
  visibility: EntityVisibility;
  // Each waypoint is either explicit coords or an entity id (resolved at build time).
  waypoints: Array<Point | { entityId: string }>;
  description?: string;
  // Resolved at build time:
  resolvedPoints?: Point[];
}

export type Point = [number, number]; // [x, y] in map coordinates (top-left origin)

export interface Region {
  id: string;
  mapId: string;
  name: string;
  entityId?: string;     // optional link to a wiki entity
  color?: string;        // CSS color, defaults derived from entity type
  fillOpacity?: number;
  strokeOpacity?: number;
  points: Point[];       // simple polygon (no holes)
  visibility: EntityVisibility;
}

export interface FogOverlay {
  mapId: string;
  enabled: boolean;
  color?: string;        // default rgba(0,0,0,0.55)
  reveals: Point[][];    // each polygon is a "hole" the players can see through
  conceals?: Point[][];  // "fog" polygons; subtract from reveals
  featherPx?: number;    // soft-edge band width, default applied by consumers
}

/** From where to where a picture comes in from each side, as parts of its width and height. */
export interface SoftEdge {
  x: [from: number, to: number];
  y: [from: number, to: number];
}

export interface MapLayer {
  id: string;
  src: string;
  /** Player builds: a small copy of `src` for where the map shows small, when it has one (R-91, `smallMapSide`). */
  small?: string;
  /** Player builds: how many px wide the picture itself is, where that isn't `width` (R-125). */
  pxWidth?: number;
  /**
   * This picture has no edge to show (R-122). Player builds: it is blended. A DM build and the
   * editor say it of one that is to fade into the land; `src` is its original there until the dev
   * server (`dmMapFiles.ts`) or the preview (`useBlend.ts`) gives the blended one (R-125, R-129).
   */
  blended?: boolean;
  /** The editor's only: the original of a picture that can't be blended, shown with an edge like it. */
  softEdge?: SoftEdge;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  zIndex: number;
  rotation?: number;
  tileSrc?: string;
}

/** Encrypted secret blob emitted to the player build. Plaintext never ships. */
export interface PlayerSecret {
  id: string;
  lockType: "password" | "character";
  teaser?: string;  // only for password type; intentionally public
  salt: string;     // base64, 16 random bytes
  iv: string;       // base64, 12 random bytes
  ciphertext: string; // base64( AES-GCM ciphertext || 16-byte auth tag )
}

export interface ResolvedLink {
  target: string; // raw target text from [[...]]
  resolvedId?: string; // resolved entity id when known
  display: string;
  broken: boolean;
}

/** A folder-excluded note (`_dm/`, `_drafts/`, ...) known only by its names. */
export interface ExcludedNoteName {
  id: string;
  title: string;
  aliases?: string[];
}

export interface Entity {
  id: string;            // stable slug
  title: string;
  type: string;          // settlement, region, npc, faction, event, ...
  world?: string;
  visibility: EntityVisibility;
  canon?: CanonStatus;
  aliases: string[];
  tags: string[];
  summary?: string;
  race?: string;
  images: string[];
  body: string;          // raw markdown (with DM blocks stripped for player builds in later batch)
  bodyHtml: string;      // rendered HTML with internal-link tokens
  frontmatter: Record<string, unknown>;
  sourcePath: string;
  links: ResolvedLink[];
  backlinks: { id: string; title: string }[];
  // Timeline support (Batch 7). dateLabel is the formatted date shown to
  // readers; dateValue is a sortable integer derived from the
  // world calendar (or ISO date fallback), or the note's `dateValue` override.
  // dateYear is absent when the date doesn't parse: the Timeline files those
  // events under "Undated".
  dateLabel?: string;
  dateValue?: number;
  dateYear?: number;
  /** DM/player profile fields. In player builds, only `profile.player` survives. */
  profile?: import("@/atlas/profiles/profileTypes").EntityProfile;
  /** Schema v2: the maps the DM said this entry belongs to (`belongsTo` in world.yaml).
   *  A player build names only maps that ship to its campaign, and none where the
   *  entry's own pin or region is hidden. */
  inMapIds?: string[];
  /** Entity-to-entity relationships. Filtered by visibility in player builds. */
  relationships?: import("@/atlas/profiles/profileTypes").EntityRelationship[];
  /** Optional attribution string for the entity's images (e.g. "Portrait by Evelyn K, CC BY 4.0"). */
  credit?: string;
  /** Marks of the ids it had before, never the ids (`src/atlas/formerAddress.ts`). */
  former?: string[];
  /** Encrypted secrets. Only ciphertext blobs ship in player builds — no plaintext, passphrase, or key. */
  secrets?: PlayerSecret[];
}

/** Per-placement pin styling overrides. Stored under atlas.placements[].pin in YAML.
 *  All keys are OPTIONAL — anything left unset inherits from the type-derived preset
 *  (see src/atlas/pins/presets.ts). The preset is the source of truth; YAML only
 *  stores what the DM explicitly changed, so frontmatter stays terse. */
export interface PinPlacementStyle {
  preset?: string;
  color?: string;
  icon?: string;
  shape?: "teardrop" | "circle" | "square" | "diamond" | "shield" | "star";
  labelMode?: "auto" | "always" | "never" | "hover";
  labelMinZoom?: number;
  priority?: number;
}

export interface MapPlacement {
  id: string;
  entityId: string;
  mapId: string;
  x: number;
  y: number;
  icon?: string;
  label?: string;
  visibility: EntityVisibility;
  /** v2: a map this pin opens. A player build has it only when that map is in the same build. */
  opensMapId?: string;
  /** Optional pin-styling overrides; renderer falls back to entity.type preset. */
  pin?: PinPlacementStyle;
  /** References a secret id on the entity; character-secret pins are omitted from player builds. */
  secretId?: string;
}

export interface AssetRef {
  id: string;
  src: string;
  type: "image" | "other";
}

export interface BuildReport {
  scanned: number;
  included: number;
  excluded: number;
  /**
   * Of `excluded`: notes dropped by folder / include-glob rules before parsing
   * (e.g. anything under `_drafts/` or `_dm/`). Present in DM builds only.
   */
  excludedByFolder?: number;
  /**
   * Of `excluded`: entities dropped from a player build because they resolved to
   * DM-only visibility. Always 0 for a DM build. Present in DM builds only.
   */
  excludedByVisibility?: number;
  /**
   * The folder-excluded note paths, relative to the content root, sorted.
   * DM builds only — a filename can itself be a spoiler, so this never ships to
   * players.
   */
  excludedPaths?: string[];
  /**
   * The folder-excluded notes by name, so the editor's player preview redacts
   * links to them the way the player build does. DM builds only.
   */
  excludedNotes?: ExcludedNoteName[];
  warnings: string[];
  /** Renamed to unresolvedLinks. Kept for back-compat. */
  brokenLinks: number;
  /** Wikilinks pointing at notes that don't exist yet — allowed, not an error. */
  unresolvedLinks: number;
  duplicateSlugs: number;
  strippedDmBlocks: number;
  localAssets?: number;
  externalAssets?: number;
  missingAssets?: number;
}
