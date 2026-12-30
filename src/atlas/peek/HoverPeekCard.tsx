import { useEffect, useRef } from "react";
import { MapPin } from "lucide-react";
import type { Entity } from "../content/schema";
import { InsideBrief } from "../story/InsideLists";
import type { Inside } from "../story/inside";
import { normalizeAtlasAssetUrl } from "../url";
import { AtlasImage } from "../content/AtlasImage";
import { playerTypeLabel } from "../content/typeLabel";

export interface HoverPeekCardProps {
  entity: Entity;
  hasPlacement: boolean;
  onOpen: () => void;
  onFlyToMap: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  /** The place's monuments and people (R-61). */
  inside?: Inside;
  onOpenEntity?: (id: string) => void;
  /** Names of the maps its pins in view open (R-83). */
  opens?: string[];
}

/** How much taller the `opens` line makes the card. Too little, and the card lies over its pin. */
export const PEEK_OPENS_HEIGHT = 24;

/**
 * The wheel over the card goes to what lies under it, so the map zooms as if the card weren't
 * there. Not React's `onWheel`: that one can't keep the browser from zooming the page.
 */
function useWheelThrough() {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const pass = (e: WheelEvent) => {
      const under = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((u) => !el.contains(u) && !u.contains(el));
      if (under && !under.dispatchEvent(new WheelEvent("wheel", e))) e.preventDefault();
    };
    el.addEventListener("wheel", pass, { passive: false });
    return () => el.removeEventListener("wheel", pass);
  }, []);
  return card;
}

export function HoverPeekCard({
  entity,
  hasPlacement,
  onOpen,
  onFlyToMap,
  onMouseEnter,
  onMouseLeave,
  inside,
  onOpenEntity,
  opens = [],
}: HoverPeekCardProps) {
  const img =
    entity.images.length > 0 && entity.images[0] ? normalizeAtlasAssetUrl(entity.images[0]) : null;
  const typeLabel = playerTypeLabel(entity.type);
  const card = useWheelThrough();
  return (
    <div
      ref={card}
      role="dialog"
      aria-label={`${entity.title} preview`}
      aria-modal="false"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="atlas-peek-card w-60 rounded-lg border bg-background p-3 shadow-md"
    >
      <div className="flex items-start gap-2.5">
        {img && (
          <AtlasImage
            src={img}
            alt={entity.title}
            className="flex-none rounded-md object-cover"
            fallbackClassName="flex-none rounded-md bg-muted/30 border border-dashed border-border flex items-center justify-center text-[0.5625rem] text-muted-foreground text-center leading-tight px-1"
            style={{ height: 52, width: 52 }}
          />
        )}
        <div className="min-w-0 flex-1">
          {typeLabel && (
            <span className="mb-1 inline-block rounded bg-muted px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">
              {typeLabel}
            </span>
          )}
          <button
            type="button"
            onClick={onOpen}
            className="block text-left text-sm font-medium hover:underline"
          >
            {entity.title}
          </button>
        </div>
        {hasPlacement && (
          <button
            type="button"
            onClick={onFlyToMap}
            aria-label={`Show ${entity.title} on the map`}
            className="flex-none rounded-md border p-1.5 text-primary hover:bg-accent"
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {entity.summary && (
        <p className="mt-2 text-xs leading-snug text-muted-foreground">{entity.summary}</p>
      )}
      {opens.length > 0 && (
        <p className="mt-2 truncate text-xs font-medium">Opens the map {opens.join(" or ")}</p>
      )}
      {inside && onOpenEntity && <InsideBrief inside={inside} onOpenEntity={onOpenEntity} />}
    </div>
  );
}
