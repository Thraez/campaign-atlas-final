/**
 * The story on a phone or tablet (R-78): a sheet at the bottom of the map in
 * three heights. "peek" is a strip saying who or what was tapped, with the map
 * free above it; "half" and "full" are the story. It is not a modal: the map
 * can be moved while a story is open, and a tap on it folds the story back to
 * the strip. A tap on a pin doesn't: its story takes this one's place. The
 * handle is pressed or dragged; every height closes with one X.
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronUp, MapPin, X } from "lucide-react";
import type { Entity } from "@/atlas/content/schema";
import { AtlasImage } from "@/atlas/content/AtlasImage";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import { leadLine } from "@/atlas/browse/leadLine";
import { normalizeAtlasAssetUrl } from "@/atlas/url";
import { Button } from "@/components/ui/button";
import { nextSize, sheetHeightPx, sizeAfterDrag, type SheetSize } from "./storySheetSizes";

/** A finger that moved less than this pressed; more, and it dragged. */
const PRESS_PX = 6;

export function StorySheet({
  entity,
  where,
  size,
  onSize,
  onClose,
  keepOpen,
  onCloseAutoFocus,
  children,
}: {
  /** Null: closed. */
  entity: Entity | null;
  /** Where it is, in words (`whereIs`). */
  where: string | null;
  size: SheetSize;
  onSize: (size: SheetSize) => void;
  onClose: () => void;
  /** Something above the sheet takes Escape first (search, a hover card). */
  keepOpen: boolean;
  onCloseAutoFocus: (e: Event) => void;
  /** The whole story, shown at "half" and "full". */
  children: ReactNode;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const start = useRef<{ y: number; height: number } | null>(null);
  const wasDrag = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const byFinger = useRef(false);

  // A new height can take the focused button away: the keyboard goes on at the handle.
  // After a finger the sheet itself has the focus, so no ring shows round the handle.
  useEffect(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const handle = content.current?.querySelector<HTMLElement>("button");
    (byFinger.current ? content.current : handle)?.focus({ preventScroll: true });
  }, [size]);

  const grip = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!e.isPrimary || e.button !== 0) return;
      wasDrag.current = false;
      start.current = { y: e.clientY, height: sheetHeightPx(size, window.innerHeight) };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s) return;
      const by = s.y - e.clientY;
      if (!wasDrag.current && Math.abs(by) < PRESS_PX) return;
      wasDrag.current = true;
      setDragged(Math.min(Math.max(s.height + by, 40), sheetHeightPx("full", window.innerHeight)));
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const s = start.current;
      start.current = null;
      setDragged(null);
      if (!s || !wasDrag.current) return;
      const to = sizeAfterDrag(size, s.y - e.clientY, window.innerHeight);
      if (to === null) onClose();
      else onSize(to);
    },
    onPointerCancel: () => {
      start.current = null;
      setDragged(null);
    },
  };
  /** The press that ends a drag is not a press. */
  const press = () => {
    if (wasDrag.current) wasDrag.current = false;
    else onSize(nextSize(size));
  };

  return (
    <Dialog.Root open={!!entity} modal={false} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          ref={content}
          aria-describedby={undefined}
          onPointerDownCapture={() => (byFinger.current = true)}
          onKeyDownCapture={() => {
            byFinger.current = false;
            // A touch drag sends no click after it: the next key press is a press again.
            wasDrag.current = false;
          }}
          data-size={size}
          data-dragging={dragged !== null ? "" : undefined}
          className="atlas-story-sheet fixed inset-x-0 bottom-0 z-40 mx-auto flex flex-col overflow-hidden rounded-t-2xl border border-b-0 border-border bg-card shadow-2xl outline-none sm:max-w-2xl"
          style={dragged !== null ? { height: dragged } : undefined}
          onEscapeKeyDown={(e) => keepOpen && e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => {
            const on = e.detail.originalEvent.target;
            if (!(on instanceof Element) || !on.closest("#atlas-main")) return;
            // A pin keeps its click to itself, but not one that is let go just beside it.
            if (!on.closest(".atlas-viewer-pin")) onSize("peek");
          }}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <Dialog.Title className="sr-only">{entity?.title ?? ""}</Dialog.Title>
          {entity && size === "peek" ? (
            <div className="flex min-h-0 flex-1 items-start pr-1">
              <button
                type="button"
                {...grip}
                onClick={press}
                aria-label={`Read about ${entity.title}`}
                className="atlas-focus-ring flex h-full min-w-0 flex-1 touch-none select-none flex-col gap-2 px-4 pt-2 text-left"
              >
                <Pill />
                <Strip entity={entity} where={where} />
              </button>
              <Button
                variant="ghost"
                size="icon"
                className="mt-1 shrink-0"
                onClick={onClose}
                aria-label="Close panel"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ) : (
            entity && (
              <>
                <button
                  type="button"
                  {...grip}
                  onClick={press}
                  aria-label={size === "half" ? "Make the story taller" : "Make the story shorter"}
                  className="atlas-focus-ring flex h-7 w-full shrink-0 touch-none select-none items-start pt-2"
                >
                  <Pill />
                </button>
                <div className="-mt-2 min-h-0 flex-1">{children}</div>
              </>
            )
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const Pill = () => (
  <span
    className="mx-auto h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/50"
    aria-hidden="true"
  />
);

/** Who or what this is, in the space of two lines and a picture. */
function Strip({ entity, where }: { entity: Entity; where: string | null }) {
  const type = playerTypeLabel(entity.type);
  const lead = leadLine(entity);
  const tile =
    "aspect-square w-[min(4.5rem,22vw)] shrink-0 self-start rounded border border-border";
  return (
    <span className="flex min-h-0 w-full gap-3">
      {entity.images[0] && (
        <AtlasImage
          src={normalizeAtlasAssetUrl(entity.images[0])}
          alt=""
          className={`${tile} object-cover`}
          fallbackClassName="hidden"
        />
      )}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words font-display text-lg leading-tight">
          {entity.title}
        </span>
        {(type || where) && (
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {type && (
              <span className="shrink-0 text-[0.625rem] uppercase tracking-wider [@media(max-width:16rem)]:hidden">
                {type}
              </span>
            )}
            {where && (
              <span className="flex min-w-0 items-center gap-1">
                <MapPin className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">{where}</span>
              </span>
            )}
          </span>
        )}
        {lead ? (
          <span className="line-clamp-2 font-prose text-sm leading-snug text-foreground/85 [@media(max-width:16rem)]:line-clamp-1">
            {lead}
          </span>
        ) : (
          <span className="flex items-center gap-1 text-sm text-primary">
            <ChevronUp className="h-4 w-4" aria-hidden="true" /> Read more
          </span>
        )}
      </span>
    </span>
  );
}
