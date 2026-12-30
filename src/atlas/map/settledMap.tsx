/**
 * What stands round the canvas (the legend, the minimap, the scale bar, the credits, the hint)
 * is about one map, and a zoom handoff changes which. It waits: only once the map has stood still
 * for a moment do they go over to the new one, in one short fade (R-123). Zooming through
 * three maps in one go changes them once, and the handoff itself has nothing to draw.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useMap } from "react-leaflet";

/** The map has stopped when nothing has moved it for this long. */
export const SETTLED_MS = 200;
/** Out and in again, each: `src/index.css` has the same number. */
export const CHROME_FADE_MS = 100;
/** On the element that holds the chrome while it changes: "out", then "in". */
export const CHROME_ATTRIBUTE = "data-chrome";

const MOVES = "movestart move moveend zoomstart zoom zoomend zoomanim";

/** Inside the map: calls back when it has stood still. */
function WhenStill({ onStill, onMove }: { onStill: () => void; onMove: () => void }) {
  const map = useMap();
  useEffect(() => {
    let timer = window.setTimeout(onStill, SETTLED_MS);
    const again = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(onStill, SETTLED_MS);
      onMove();
    };
    map.on(MOVES, again);
    return () => {
      window.clearTimeout(timer);
      map.off(MOVES, again);
    };
  }, [map, onStill, onMove]);
  return null;
}

/**
 * The map the chrome is about: `current`, except from a handoff until the map has settled.
 * `handedOver` goes with the handoff, `now` with every other change of map, which one
 * asked for: the chrome goes along at once. Put `watch` inside the map.
 */
export function useSettledMap(
  current: string | null,
  holder: RefObject<HTMLElement | null>,
  reduceMotion: boolean,
): {
  chromeId: string | null;
  /** A handoff has gone before the chrome. */
  behind: boolean;
  handedOver: (from: string | null) => void;
  now: () => void;
  watch: ReactNode;
} {
  const [held, setHeld] = useState<{ id: string | null } | null>(null);
  const fade = useRef(0);
  /** The chrome is faded out and about to come back as another map's. */
  const coming = useRef(false);
  const mark = useCallback(
    (to: "out" | "in" | null) => {
      if (to) holder.current?.setAttribute(CHROME_ATTRIBUTE, to);
      else holder.current?.removeAttribute(CHROME_ATTRIBUTE);
    },
    [holder],
  );

  const handedOver = useCallback((from: string | null) => setHeld((h) => h ?? { id: from }), []);
  const now = useCallback(() => setHeld(null), []);
  const same = held !== null && held.id === current;
  const onStill = useCallback(() => {
    const change = () => startTransition(() => setHeld(null));
    if (same || reduceMotion) return change();
    mark("out");
    fade.current = window.setTimeout(() => {
      coming.current = true;
      change();
    }, CHROME_FADE_MS);
  }, [same, reduceMotion, mark]);
  const onMove = useCallback(() => {
    window.clearTimeout(fade.current);
    mark(null);
  }, [mark]);

  useLayoutEffect(() => {
    if (held) return;
    window.clearTimeout(fade.current);
    if (!coming.current) return mark(null);
    coming.current = false;
    mark("in");
    fade.current = window.setTimeout(() => mark(null), CHROME_FADE_MS);
  }, [held, mark]);
  useEffect(() => () => window.clearTimeout(fade.current), []);

  return {
    chromeId: held ? held.id : current,
    behind: held !== null,
    handedOver,
    now,
    watch: held && <WhenStill onStill={onStill} onMove={onMove} />,
  };
}

/**
 * A part of the page that a handoff leaves as it is: while `still`, it isn't drawn again. The
 * page draws it right after, when the browser has time.
 */
export const Held = memo(
  function Held({ children }: { still: boolean; children: ReactNode }) {
    return <>{children}</>;
  },
  (_before, next) => next.still,
);
