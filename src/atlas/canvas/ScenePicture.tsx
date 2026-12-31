/**
 * One map of the scene (R-123): its pictures, in percentages of the map's box, which
 * `SceneLayer` places. And the sea's colours, under them all.
 *
 * - Chart paper (P-07): a map that would leave a hole while it loads lies on a drawn chart
 *   until its pictures are in. A map inside another needs none: it comes in over its parent.
 * - Small copies (R-91): a player build gives a picture a small copy (`layer.small`). It comes
 *   first, and the whole picture when the map is on screen larger than the copy, or soon will be.
 * - Blended maps (R-122): their pictures run over into the sea, past the map's edge, so they
 *   have no paper. All of it comes finished from the build: the browser only stacks pictures.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
} from "react";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import type { MapLayer, SeaTint } from "../content/schema";
import type { MapTreeNode } from "../ocean/mapTree";
import { normalizeAtlasAssetUrl } from "../url";
import { isBlended, softEdgeStyle } from "./canvasGeometry";
import type { Cover } from "./CurrentReveal";
import { GRAIN_CLASS, grainSizes } from "./seaGrain";
import { PaperSheet } from "./PaperSheet";
import {
  PICTURE_CLASS,
  isKnown,
  PICTURE_FADE_MS,
  PICTURE_START_CLASS,
  showLoadedPicture,
} from "./pictureReveal";

type PictureElement = Element | null | undefined;

/**
 * Pictures that show once loaded (P-07): `onLoad` takes each loaded picture's
 * element, `onError` each one that failed, both with the picture's id. `shown` is
 * called when the loaded picture shows, which is after it has decoded. The paper
 * is `done` once every picture has settled and at least one has loaded: a failed
 * layer among loaded ones lets the paper go (no tan box around transparent art),
 * a map whose pictures all failed keeps it. A picture and its small copy have one
 * id: the first to load counts, and a copy that fails is not told. A new
 * `resetKey` (another set of pictures) counts again those that are still on the
 * map: a picture that stays has loaded already and won't say so twice (R-67).
 * `allKnown`: the pictures have been here before.
 * `covered`: the paper lies over the pictures (R-115), so they show under it at once.
 */
function usePictureReveal(total: number, resetKey: string, covered: boolean, allKnown: boolean) {
  const motion = !useReduceMotion();
  // Read when a picture loads, outside React's render.
  const motionRef = useRef(motion);
  useLayoutEffect(() => {
    motionRef.current = motion && !covered;
  }, [motion, covered]);
  const seen = useRef(new WeakSet<Element>());
  /** Each settled picture element: its picture's id, and whether it loaded. */
  const settled = useRef(new Map<Element, { id: string; ok: boolean }>());
  const [{ loaded, count }, setCount] = useState({ loaded: 0, count: 0 });
  const recount = useCallback(() => {
    for (const el of settled.current.keys()) if (!el.isConnected) settled.current.delete(el);
    const all = [...settled.current.values()];
    const ids = (of: typeof all) => new Set(of.map((p) => p.id)).size;
    setCount({ loaded: ids(all.filter((p) => p.ok)), count: ids(all) });
  }, []);
  // After the effects that take the old pictures off the map.
  useEffect(recount, [recount, resetKey]);
  const settle = useCallback(
    (el: Element, id: string, ok: boolean) => {
      settled.current.set(el, { id, ok });
      recount();
    },
    [recount],
  );
  const onLoad = useCallback(
    (el: PictureElement, id: string, shown?: () => void) => {
      if (!el || seen.current.has(el)) return;
      seen.current.add(el);
      showLoadedPicture(
        el,
        () => motionRef.current,
        () => {
          settle(el, id, true);
          shown?.();
        },
      );
    },
    [settle],
  );
  const onError = useCallback(
    (el: PictureElement, id: string) => {
      // Not `seen`: it is asked for again.
      if (el && !seen.current.has(el)) settle(el, id, false);
    },
    [settle],
  );
  const done = allKnown || total === 0 || (count >= total && loaded > 0);
  return { motion, done, failed: !done && count >= total, onLoad, onError };
}

/** Turns true a little after the whole picture shows, when it has faded in over its small copy. */
function useWholeIn(known: boolean): [whole: boolean, shown: () => void] {
  const [whole, setWhole] = useState(known);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const shown = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setWhole(true), PICTURE_FADE_MS + 50);
  }, []);
  return [whole, shown];
}

/** The pauses before a picture that could not be loaded is asked for again. */
const AGAIN_MS = [2000, 4000, 8000, 15_000, 30_000, 60_000];

/**
 * Asks for a picture again that could not be loaded: after a pause, once the device is online
 * again, or as one comes `near` its map again. Else a land would stay blurred on a weak connection
 * until it leaves the screen. The last two start the pauses anew: a browser is online a moment
 * before its service worker is, so the first try then often fails too.
 */
function useAgain(src: string, near: boolean) {
  const times = useRef(0);
  /** Asks at once; null while there is nothing to ask for. */
  const now = useRef<(() => void) | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const loaded = useCallback(() => stop.current?.(), []);
  useEffect(() => loaded, [loaded, src]);
  const failed = useCallback(
    (el: HTMLImageElement) => {
      loaded();
      const again = () => {
        loaded();
        el.setAttribute("src", src);
      };
      const later = () => {
        times.current++;
        again();
      };
      now.current = () => {
        times.current = 0;
        again();
      };
      const online = now.current;
      const pause = AGAIN_MS[times.current];
      const timer = pause === undefined ? undefined : setTimeout(later, pause);
      window.addEventListener("online", online);
      stop.current = () => {
        clearTimeout(timer);
        window.removeEventListener("online", online);
        stop.current = now.current = null;
      };
    },
    [src, loaded],
  );
  useEffect(() => {
    if (near) now.current?.();
  }, [near]);
  return { failed, loaded };
}

type Known = MutableRefObject<Set<string>>;
type Box = (key: string, el: HTMLElement | null) => void;

const pc = (n: number, of: number) => `${(n / of) * 100}%`;

/** A picture's place in a map of `w` x `h`. */
const placeIn = (
  p: { x: number; y: number; width: number; height: number },
  w: number,
  h: number,
): CSSProperties => ({
  left: pc(p.x, w),
  top: pc(p.y, h),
  width: pc(p.width, w),
  height: pc(p.height, h),
});

/** One layer: its small copy, the whole picture, or while that comes in both. */
function Layer({
  layer: l,
  style,
  whole,
  near,
  known,
  onLoad,
  onError,
}: {
  layer: MapLayer;
  style: CSSProperties;
  /** The map is shown too large for the small copy, or has been. */
  whole: boolean;
  /** It is so now. */
  near: boolean;
  known: Known;
  onLoad: (el: PictureElement, id: string, shown?: () => void) => void;
  onError: (el: PictureElement, id: string) => void;
}) {
  const [noCopy, setNoCopy] = useState(false);
  const [wholeIn, wholeShown] = useWholeIn(known.current.has(l.src));
  const small = noCopy ? undefined : l.small;
  const img = (src: string, handlers: { onLoad: () => void; onError: () => void }) => {
    const back = known.current.has(src);
    return { ...handlers, src: normalizeAtlasAssetUrl(src), back };
  };
  const pictures = [
    small &&
      !wholeIn &&
      img(small, { onLoad: () => known.current.add(small), onError: () => setNoCopy(true) }),
    (whole || !small) && img(l.src, { onLoad: () => known.current.add(l.src), onError: () => {} }),
  ];
  return (
    <>
      {pictures.map(
        (p, i) =>
          p && (
            <Picture
              key={i}
              src={p.src}
              back={p.back}
              near={near}
              style={style}
              onLoad={(el) => {
                p.onLoad();
                onLoad(el, l.id, i === 1 && small ? wholeShown : undefined);
              }}
              onError={(el) => {
                p.onError();
                if (i === 1) onError(el, l.id);
              }}
            />
          ),
      )}
    </>
  );
}

/** Its classes are set once: `pictureReveal.ts` changes them on the element. */
function Picture({
  src,
  back,
  near = true,
  style,
  onLoad,
  onError,
}: {
  src: string;
  /** Shown before: it is there at once. */
  back: boolean;
  /** One looks at its map from close by. */
  near?: boolean;
  style: CSSProperties;
  onLoad: (el: HTMLImageElement) => void;
  onError: (el: HTMLImageElement) => void;
}) {
  const [start] = useState(back);
  const again = useAgain(src, near);
  return (
    <img
      alt=""
      draggable={false}
      decoding={start ? "sync" : "async"}
      className={start ? PICTURE_CLASS : PICTURE_START_CLASS}
      src={src}
      style={style}
      onLoad={(e) => {
        again.loaded();
        onLoad(e.currentTarget);
      }}
      onError={(e) => {
        again.failed(e.currentTarget);
        onError(e.currentTarget);
      }}
    />
  );
}

export function ScenePicture({
  node,
  whole,
  near,
  copies,
  paper,
  tint,
  cover,
  box,
  known,
  onDone,
}: {
  node: MapTreeNode;
  whole: boolean;
  near: boolean;
  /** Draw the copies beside a map that wraps. */
  copies: boolean;
  paper: boolean;
  /** Draw the map's own sea under it: there is no ocean. */
  tint: boolean;
  /** Its first visit (R-115). */
  cover: Cover | null;
  box: Box;
  /** The pictures this canvas has shown. */
  known: Known;
  /** Whether its picture is there (`back`: from the start); or, `failed`, none of it could be loaded. */
  onDone: (id: string, done: boolean, how: { failed?: boolean; back?: boolean }) => void;
}) {
  const { map } = node;
  const { id, width: w, height: h } = map;
  const layers = useMemo(() => [...map.layers].sort((a, b) => a.zIndex - b.zIndex), [map.layers]);
  const blended = isBlended(map);
  // With a mask over it the picture must be a layer of its own, or it is less sharp.
  const edge = useMemo(() => softEdgeStyle(map), [map]);
  const covered = !!cover && !cover.over;
  const [allKnown] = useState(() => isKnown(map, known.current));
  const { motion, done, failed, onLoad, onError } = usePictureReveal(
    layers.length,
    layers.map((l) => l.id).join(),
    covered,
    allKnown,
  );
  useLayoutEffect(() => {
    onDone(id, done, { failed, back: allKnown });
    return () => onDone(id, false, {});
  }, [id, done, failed, allKnown, onDone]);
  const ref = useCallback((el: HTMLElement | null) => box(id, el), [box, id]);
  const rising = !blended || !covered ? "" : cover.phase === "running" ? " is-map-rising" : " is-map-waiting"; // prettier-ignore
  return (
    <div ref={ref} className={`atlas-scene__map${rising}`} data-canvas-map={id} style={edge}>
      {tint && map.tint && <Sea tint={map.tint} style={placeIn(map.tint, w, h)} />}
      {tint && map.tint && <SeaGrain tint={map.tint} style={placeIn(map.tint, w, h)} />}
      {paper && !blended && (
        // Gone at once after a first visit: eased, it would come back for a moment.
        <PaperSheet w={w} h={h} done={done && !covered} motion={motion && !cover?.over} />
      )}
      {layers.map((l) => (
        <Layer
          key={l.id}
          layer={l}
          style={{ ...placeIn(l, w, h), opacity: l.opacity, willChange: edge && "transform" }}
          whole={whole}
          near={near}
          known={known}
          onLoad={onLoad}
          onError={onError}
        />
      ))}
      {copies && done && (
        <div className="atlas-scene__copies">
          {[-w, w].flatMap((dx) =>
            layers.map((l) => (
              <img
                key={`${l.id} ${dx}`}
                alt=""
                draggable={false}
                src={normalizeAtlasAssetUrl(whole || !l.small ? l.src : l.small)}
                style={{ ...placeIn({ ...l, x: l.x + dx }, w, h), opacity: l.opacity }}
              />
            )),
          )}
        </div>
      )}
    </div>
  );
}

/** The sea's colour round the blended maps (R-122). It fades in; without it the sea is its base colour. */
function Sea({ tint, style }: { tint: SeaTint; style: CSSProperties }) {
  const motion = !useReduceMotion();
  return (
    <Picture
      src={normalizeAtlasAssetUrl(tint.src)}
      back={false}
      style={style}
      onLoad={(el) => showLoadedPicture(el, () => motion)}
      onError={() => {}}
    />
  );
}

/** How far the grain goes on past the sea's colours on each side, in their own size. */
const GRAIN_PAST = 1;

/**
 * The ripples of the water (R-122, engine 2): one small picture, repeated over the sea's colours
 * and far past them, so that its end is never seen. It lies there in several sizes, in parts of
 * the sea's, so they move and grow with it; `seaGrain.ts` says which of them show.
 */
function SeaGrain({ tint, style }: { tint: SeaTint; style: CSSProperties }) {
  const { grain, width, height } = tint;
  const sizes = useMemo(() => grainSizes(tint), [tint]);
  if (!grain || sizes.length === 0) return null;
  const all = 1 + 2 * GRAIN_PAST;
  const share = (size: number, of: number) => `${(size / (of * all)) * 100}%`;
  return (
    <div style={{ position: "absolute", pointerEvents: "none", ...style }}>
      {sizes.map((size) => (
        <div
          key={size}
          className={GRAIN_CLASS}
          data-size={size}
          style={{
            inset: `${-100 * GRAIN_PAST}%`,
            backgroundImage: `url(${JSON.stringify(normalizeAtlasAssetUrl(grain.src))})`,
            backgroundSize: `${share(size, width)} ${share(size, height)}`,
          }}
        />
      ))}
    </div>
  );
}

/** The ocean's colours, under every map of the scene. */
export function SeaPicture({ tint, box, boxKey }: { tint: SeaTint; box: Box; boxKey: string }) {
  const ref = useCallback((el: HTMLElement | null) => box(boxKey, el), [box, boxKey]);
  return (
    <div ref={ref} className="atlas-scene__map">
      <Sea key={tint.src} tint={tint} style={{ inset: 0, width: "100%", height: "100%" }} />
      <SeaGrain tint={tint} style={{ inset: 0, width: "100%", height: "100%" }} />
    </div>
  );
}
