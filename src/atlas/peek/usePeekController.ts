import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { PinSpot } from "../pins/pinName";
import { computePeekPosition, type PeekPosition } from "./computePeekPosition";

const OPEN_DELAY = 200;
const CLOSE_GRACE = 80;
const COOLING = 400;
const CARD = { width: 240, height: 130 };

/** What on the map brought a card up; empty for a link. */
export interface PeekFrom {
  /** The map it is on. */
  mapId?: string | null;
  pin?: PinSpot;
  /** The outline of the map the note is about. */
  frame?: boolean;
}

export interface PeekState {
  entityId: string;
  from: PeekFrom;
  position: PeekPosition;
}

export function usePeekController({
  pointerFine,
  extraHeight,
}: {
  pointerFine: boolean;
  /** How much taller than the plain card this entry's card is, so it stays on the screen. */
  extraHeight?: (entityId: string, from: PeekFrom) => number;
}) {
  const extraRef = useRef(extraHeight);
  useLayoutEffect(() => {
    extraRef.current = extraHeight;
  }, [extraHeight]);
  const [peek, setPeek] = useState<PeekState | null>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const coolingUntil = useRef(0);
  const startPt = useRef<{ x: number; y: number } | null>(null);

  const clearOpen = () => {
    if (openTimer.current) {
      clearTimeout(openTimer.current);
      openTimer.current = null;
    }
  };
  const clearClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const show = useCallback((entityId: string, rect: DOMRect, from: PeekFrom = {}) => {
    const position = computePeekPosition(
      rect,
      { width: window.innerWidth, height: window.innerHeight },
      { ...CARD, height: CARD.height + (extraRef.current?.(entityId, from) ?? 0) },
    );
    setPeek({ entityId, from, position });
  }, []);

  const scheduleClose = useCallback(() => {
    clearClose();
    closeTimer.current = window.setTimeout(() => {
      setPeek(null);
      coolingUntil.current = Date.now() + COOLING;
    }, CLOSE_GRACE);
  }, []);

  const onTriggerEnter = useCallback(
    (entityId: string, rect: DOMRect, start?: { x: number; y: number }, from?: PeekFrom) => {
      if (!pointerFine) return;
      if (Date.now() < coolingUntil.current) return;
      clearClose();
      if (peek) {
        show(entityId, rect, from);
        return;
      }
      clearOpen();
      startPt.current = start ?? null;
      openTimer.current = window.setTimeout(() => show(entityId, rect, from), OPEN_DELAY);
    },
    [pointerFine, peek, show],
  );

  const onPointerMove = useCallback((pt: { x: number; y: number }) => {
    if (!openTimer.current || !startPt.current) return;
    if (Math.hypot(pt.x - startPt.current.x, pt.y - startPt.current.y) > 5) clearOpen();
  }, []);

  const onTriggerLeave = useCallback(() => {
    clearOpen();
    scheduleClose();
  }, [scheduleClose]);
  const onCardEnter = useCallback(() => clearClose(), []);
  const onCardLeave = useCallback(() => scheduleClose(), [scheduleClose]);
  const dismiss = useCallback(() => {
    clearOpen();
    clearClose();
    setPeek(null);
    coolingUntil.current = Date.now() + COOLING;
  }, []);

  const tapPeek = useCallback(
    (entityId: string, rect: DOMRect): string => {
      if (peek?.entityId === entityId) {
        setPeek(null);
        return entityId;
      }
      show(entityId, rect);
      return "";
    },
    [peek, show],
  );

  return {
    peek,
    onTriggerEnter,
    onTriggerLeave,
    onCardEnter,
    onCardLeave,
    onPointerMove,
    dismiss,
    show,
    tapPeek,
  };
}
