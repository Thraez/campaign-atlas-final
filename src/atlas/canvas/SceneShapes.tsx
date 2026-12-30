/**
 * The areas, routes and grids on the canvas (R-123): of every map one sees from near enough,
 * not only of the current one. The caller draws them (`renderMap`); this says where each map
 * lies in the view, and how visible its shapes are: `detail` in `scene.ts`.
 *
 * - They are layers of Leaflet's, in the view's pixels. A zoom handoff gives them other
 *   coordinates and keeps their elements.
 * - They come into the page a little before they show, and leave it when the map stands still.
 * - What is hardly there takes no press. Only the shapes of the current map are stops for the
 *   Tab key and a screen reader.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type ReactNode,
  type Ref,
} from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { COPY_ATTRIBUTE, SHAPE_ATTRIBUTE, type MapPlace } from "../map/mapPlace";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import { scaleOf } from "./matrix";
import { whenIdle } from "./pins";
import { placeInView, worldToView, type Scene } from "./scene";

/** Draws what lies on a map, at its place in the view. */
export type RenderMap = (node: MapTreeNode, at: MapPlace) => ReactNode;

export interface ShapeDriver {
  /** `from`: the scene a running zoom transition began with. */
  show(scene: Scene, from?: Scene): void;
}

/** Leaflet's zoom transition, which they keep pace with. */
const WITH_ZOOM = "opacity 0.25s linear, visibility 0.25s linear";

const OnMap = memo(function OnMap({
  tree,
  currentId,
  viewHeight,
  node,
  dx,
  render,
}: {
  tree: MapTree;
  currentId: string | null;
  viewHeight: number;
  node: MapTreeNode;
  dx: number;
  render: RenderMap;
}) {
  const at = useMemo((): MapPlace | null => {
    const view = currentId === null ? { kind: "ocean" as const } : { kind: "map" as const, mapId: currentId }; // prettier-ignore
    const place = placeInView(tree, view, node.map.id);
    const world = worldToView(tree, view);
    return place && world
      ? { place, viewHeight, dx, ground: scaleOf(place) / scaleOf(world) }
      : null;
  }, [tree, currentId, viewHeight, node, dx]);
  return <>{at && render(node, at)}</>;
});

export function SceneShapes({
  tree,
  currentId,
  viewHeight,
  maps,
  render,
  driver,
}: {
  tree: MapTree;
  currentId: string | null;
  viewHeight: number;
  /** From the bottom to the top. */
  maps: { node: MapTreeNode; copies: boolean }[];
  render?: RenderMap;
  driver: Ref<ShapeDriver>;
}) {
  const map = useMap();
  const paths = useRef<SVGElement[]>([]);
  const written = useRef(new WeakMap<Element, string>());
  const shot = useRef<{ scene: Scene; from?: Scene } | null>(null);

  const paint = useCallback(
    (els: SVGElement[], scene: Scene, fades: boolean) => {
      const by = new Map(scene.maps.map((m) => [m.id, m]));
      for (const el of els) {
        const m = by.get(el.getAttribute(SHAPE_ATTRIBUTE)!);
        const all = m?.drawn ? m.detail * (el.hasAttribute(COPY_ATTRIBUTE) ? m.copies : 1) : 0;
        const seen = +all.toFixed(3);
        const now = `${seen} ${fades}`;
        if (written.current.get(el) === now) continue;
        written.current.set(el, now);
        if (seen === 0 && el === document.activeElement) {
          map.getContainer().focus({ preventScroll: true });
        }
        el.style.transition = fades ? WITH_ZOOM : "";
        el.style.opacity = seen === 1 ? "" : String(seen);
        el.style.visibility = seen === 0 ? "hidden" : "";
        el.style.pointerEvents = seen < 0.5 ? "none" : "";
      }
    },
    [map],
  );

  const attend = useCallback(
    (els: SVGElement[]) => {
      for (const el of els) {
        if (!el.hasAttribute("role")) continue;
        const main =
          el.getAttribute(SHAPE_ATTRIBUTE) === currentId && !el.hasAttribute(COPY_ATTRIBUTE);
        // Not under the reader's hands: when the focus has gone on.
        if (!main && el === document.activeElement) {
          el.addEventListener("blur", () => attend([el]), { once: true });
          continue;
        }
        el.setAttribute("tabindex", main ? "0" : "-1");
        if (main) el.removeAttribute("aria-hidden");
        else el.setAttribute("aria-hidden", "true");
      }
    },
    [currentId],
  );

  useImperativeHandle(
    driver,
    () => ({
      show(scene, from) {
        shot.current = { scene, from };
        paint(paths.current, scene, !!from);
      },
    }),
    [paint],
  );

  // Leaflet's layers are in the page after the effects of their own.
  useEffect(() => {
    const before = new Set(paths.current);
    const pane = map.getPane("overlayPane");
    paths.current = [...(pane?.querySelectorAll<SVGElement>(`[${SHAPE_ATTRIBUTE}]`) ?? [])];
    const fresh = paths.current.filter((el) => !before.has(el));
    if (!fresh.length) return;
    attend(fresh);
    if (!shot.current) return;
    const { scene, from } = shot.current;
    const zooming = !!(map as unknown as { _animatingZoom?: boolean })._animatingZoom;
    if (from && zooming) {
      paint(fresh, from, false);
      void fresh[0].getBoundingClientRect(); // so that the browser fades from there
    }
    paint(fresh, scene, !!from && zooming);
  });

  useEffect(() => whenIdle(() => attend(paths.current)), [attend]);

  // A name or a card that is open lies at a spot in the old view's pixels.
  useEffect(
    () => () => {
      if (!(map instanceof L.Map)) return; // a stand-in (tests)
      map.closePopup();
      map.eachLayer((l: L.Layer) => {
        const tip = l.getTooltip?.();
        if (tip?.options.sticky && tip.isOpen()) l.closeTooltip();
      });
    },
    [map, currentId],
  );

  if (!render) return null;
  return maps.flatMap(({ node, copies }) =>
    (copies ? [-node.map.width, 0, node.map.width] : [0]).map((dx) => (
      <OnMap
        key={`${node.map.id}@${dx}`}
        tree={tree}
        currentId={currentId}
        viewHeight={viewHeight}
        node={node}
        dx={dx}
        render={render}
      />
    )),
  );
}
