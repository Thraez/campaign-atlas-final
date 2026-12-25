/**
 * The "Inside" part of a story panel, and its short form for hover cards and
 * map popups. PLAYER-SAFE: the player bundle imports this file.
 */
import type { ReactNode } from "react";
import { Map as MapIcon } from "lucide-react";
import type { Entity, MapDocument } from "@/atlas/content/schema";
import { AtlasImage } from "@/atlas/content/AtlasImage";
import { normalizeAtlasAssetUrl } from "@/atlas/url";
import { isEmptyInside, type Inside } from "./inside";

/** What a card has room for (docs/rebuild-2026-11/ux-flows.md, P3). */
const CARD_MONUMENTS = 3;
const CARD_PEOPLE = 5;

const chip =
  "atlas-phone-target text-xs px-2 py-1 max-md:px-3 rounded bg-muted hover:bg-accent transition text-left";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs text-muted-foreground">{label}</h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export function MonumentStrip({
  monuments,
  onOpenEntity,
  small,
}: {
  monuments: Entity[];
  onOpenEntity: (id: string) => void;
  small?: boolean;
}) {
  return (
    <ul className="flex list-none gap-2 overflow-x-auto pb-1 pl-0" aria-label="Monuments">
      {monuments.map((m) => (
        <li key={m.id} className={small ? "w-[4.25rem] flex-none" : "w-36 flex-none"}>
          <button
            type="button"
            onClick={() => onOpenEntity(m.id)}
            className="atlas-focus-ring group block w-full rounded text-left"
          >
            <AtlasImage
              src={normalizeAtlasAssetUrl(m.images[0])}
              alt=""
              loading="lazy"
              className={`${small ? "h-12" : "h-24"} w-full rounded border border-border object-cover transition group-hover:border-primary`}
              fallbackClassName={`${small ? "h-12" : "h-24"} w-full rounded border border-dashed border-border bg-muted/30 text-[0.5625rem] text-muted-foreground flex items-center justify-center text-center`}
            />
            <span
              className={`mt-1 block leading-tight group-hover:underline ${small ? "line-clamp-2 text-[0.625rem]" : "text-xs font-medium"}`}
            >
              {m.title}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function InsideLists({
  inside,
  onOpenEntity,
  onEnterMap,
  compact,
}: {
  inside: Inside;
  onOpenEntity: (id: string) => void;
  onEnterMap?: (mapId: string) => void;
  /** In a map popup: no heading, small pictures, and a long list scrolls. */
  compact?: boolean;
}) {
  if (isEmptyInside(inside)) return null;
  const entries = (label: string, list: Entity[]) =>
    list.length > 0 && (
      <Row label={label}>
        {list.map((e) => (
          <button key={e.id} type="button" className={chip} onClick={() => onOpenEntity(e.id)}>
            {e.title}
          </button>
        ))}
      </Row>
    );
  return (
    <section
      className={`border-t border-border ${compact ? "atlas-popup-story mt-2 max-h-[40vh] space-y-2 overflow-y-auto pt-2" : "space-y-3 pt-3"}`}
      aria-label="Inside"
    >
      {!compact && <h2 className="font-display text-base text-foreground">Inside</h2>}
      {inside.monuments.length > 0 && (
        <MonumentStrip small={compact} monuments={inside.monuments} onOpenEntity={onOpenEntity} />
      )}
      {entries("People", inside.people)}
      {entries("Places", inside.places)}
      {onEnterMap && inside.maps.length > 0 && (
        <Row label="Maps">
          {inside.maps.map((m: MapDocument) => (
            <button
              key={m.id}
              type="button"
              className={`${chip} inline-flex items-center gap-1`}
              onClick={() => onEnterMap(m.id)}
            >
              <MapIcon className="h-3 w-3" aria-hidden="true" /> {m.name}
            </button>
          ))}
        </Row>
      )}
      {entries("Also here", inside.others)}
    </section>
  );
}

/** A card's few monuments and people. Nothing when the place has neither. */
export function InsideBrief({
  inside,
  onOpenEntity,
}: {
  inside: Inside;
  onOpenEntity: (id: string) => void;
}) {
  const people = inside.people.slice(0, CARD_PEOPLE);
  const more = inside.people.length - people.length;
  if (inside.monuments.length === 0 && people.length === 0) return null;
  return (
    <div className="mt-2 space-y-2 border-t border-border pt-2">
      {inside.monuments.length > 0 && (
        <MonumentStrip
          small
          monuments={inside.monuments.slice(0, CARD_MONUMENTS)}
          onOpenEntity={onOpenEntity}
        />
      )}
      {people.length > 0 && (
        <p className="text-xs leading-snug">
          <span className="text-muted-foreground">People: </span>
          {people.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              <button type="button" className="hover:underline" onClick={() => onOpenEntity(p.id)}>
                {p.title}
              </button>
            </span>
          ))}
          {more > 0 && <span className="text-muted-foreground"> and {more} more</span>}
        </p>
      )}
    </div>
  );
}

/** How much taller `InsideBrief` makes a card, for placing it on the screen. */
export function insideBriefHeight(inside: Inside): number {
  return (inside.monuments.length > 0 ? 95 : 0) + (inside.people.length > 0 ? 55 : 0);
}
