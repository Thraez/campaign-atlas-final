/**
 * The players' page inside the table window (R-123, part 5): the map from edge to edge, where the
 * window round it says, and the card of one place. Nothing here can be pressed. It lives in a build
 * that passed every scan, and a public site has no such page: only the DM's own server sends
 * `PREVIEW_MARK`.
 *
 * PLAYER-SAFE: import nothing editor-only.
 */
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { useMap } from "react-leaflet";
import type { Map as LeafletMap } from "leaflet";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import { isPreview } from "@/pwa";
import NotFound from "@/pages/NotFound";
import {
  AtlasCanvas,
  type CanvasCamera,
  type CanvasPins,
  type RenderMap,
} from "../canvas/AtlasCanvas";
import { fromLatLng } from "../canvas/canvasGeometry";
import { PICTURE_FADE_MS } from "../canvas/pictureReveal";
import { AtlasImage } from "../content/AtlasImage";
import { loadAtlasContent } from "../content/loader";
import type { AtlasProject, Entity } from "../content/schema";
import { MapShapes } from "../map/MapShapes";
import { buildMapTree, worldTurn, type MapTree } from "../ocean/mapTree";
import type { TreeView, ViewCamera } from "../ocean/zoomHandoff";
import { namedAsPin } from "../pins/pinName";
import { pinsToMaps } from "../pins/rank";
import { normalizeAtlasAssetUrl } from "../url";
import { hostOrigin, readTableMessage, type TableMessage, type TableReady } from "./messages";
import { sameGround, withinOcean, zoomForSpan } from "./tableView";

const noop = () => {};
const heightOf = (tree: MapTree, view: TreeView) =>
  view.kind === "ocean" ? tree.ocean?.height : tree.byId.get(view.mapId)?.map.height;
const sameView = (a: TreeView, b: TreeView) =>
  a.kind === "ocean" ? b.kind === "ocean" : b.kind === "map" && a.mapId === b.mapId;

/** The Leaflet map, for its live camera. Nobody moves it by hand. */
function Hold({ map: ref }: { map: MutableRefObject<LeafletMap | null> }) {
  const map = useMap();
  useEffect(() => {
    ref.current = map;
    for (const by of [map.dragging, map.keyboard, map.doubleClickZoom, map.touchZoom]) {
      by?.disable();
    }
    map.zoomControl?.remove();
    return () => {
      ref.current = null;
    };
  }, [map, ref]);
  return null;
}

/** Name, first picture and summary. */
function PlaceCard({ entity }: { entity: Entity }) {
  const picture = entity.images[0];
  return (
    <aside className="atlas-table__card" aria-label={entity.title}>
      {picture && <AtlasImage src={normalizeAtlasAssetUrl(picture)} alt="" />}
      <h1>{entity.title}</h1>
      {entity.summary && <p>{entity.summary}</p>}
    </aside>
  );
}

interface Shot {
  view: TreeView;
  camera: CanvasCamera;
  glide: number;
  /** Where it glides to once `camera` is on screen. */
  then: ViewCamera | null;
}

function TableMap({
  project,
  message,
  onDrawn,
}: {
  project: AtlasProject;
  message: TableMessage;
  onDrawn: (n: number) => void;
}) {
  const tree = useMemo(() => buildMapTree(project), [project]);
  const reduceMotion = useReduceMotion();
  const box = useRef<HTMLDivElement>(null);
  const leaflet = useRef<LeafletMap | null>(null);

  /** The first thing seen: all of the ocean, or the outermost map. */
  const [shot, setShot] = useState<Shot>(() => ({
    view:
      tree.ocean || !tree.roots[0]
        ? { kind: "ocean" }
        : { kind: "map", mapId: tree.roots[0].map.id },
    camera: "fit",
    glide: 0,
    then: null,
  }));
  const shown = useRef(shot);
  const show = useCallback((next: Shot) => {
    shown.current = next;
    setShot(next);
  }, []);

  /** Goes to the DM's view: a glide where there is ground in between, else a jump. */
  const look = message.view;
  const go = useCallback(
    (jump: boolean) => {
      const el = box.current;
      if (!look || !el || !(el.clientWidth > 0 && el.clientHeight > 0)) return;
      const view: TreeView =
        look.map === null ? { kind: "ocean" } : { kind: "map", mapId: look.map };
      if (heightOf(tree, view) === undefined) return;
      const node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
      const screen = { width: el.clientWidth, height: el.clientHeight };
      const wanted: ViewCamera = {
        center: look.center,
        zoom: zoomForSpan(look.span, node ? worldTurn(tree, node) : 0, screen),
      };
      const camera = view.kind === "ocean" ? withinOcean(tree, wanted, screen) : wanted;
      const { view: from, camera: before, glide } = shown.current;
      const map = leaflet.current;
      const fromHeight = heightOf(tree, from);
      // The first view of a build is there at once.
      if (jump || before === "fit" || !map || fromHeight === undefined) {
        return show({ view, camera, glide, then: null });
      }
      if (sameView(from, view)) return show({ view, camera, glide: glide + 1, then: null });
      const now = { center: fromLatLng(fromHeight, map.getCenter()), zoom: map.getZoom() };
      const start = sameGround(tree, from, now, view);
      show(
        start ? { view, camera: start, glide, then: camera } : { view, camera, glide, then: null },
      );
    },
    [look, tree, show],
  );
  // Only for a new place: the open card alone moves nothing.
  const spot = JSON.stringify(look && [look.map, look.center, look.span]);
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  }, [go]);
  useEffect(() => goRef.current(reduceMotion), [spot, reduceMotion]);
  useEffect(() => {
    if (shot.then) show({ ...shot, camera: shot.then, glide: shot.glide + 1, then: null });
  }, [shot, show]);
  // Full screen: another size for the same ground.
  useEffect(() => {
    const again = () => goRef.current(true);
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
  }, []);

  // Drawn: every picture there is has come in, and has faded in.
  const { n } = message;
  useEffect(() => {
    let since = 0;
    const timer = setInterval(() => {
      const pictures = [...(box.current?.querySelectorAll("img") ?? [])];
      if (!leaflet.current || !pictures.every((img) => img.complete)) since = 0;
      else if (since === 0) since = performance.now();
      else if (performance.now() - since > PICTURE_FADE_MS + 100) {
        clearInterval(timer);
        onDrawn(n);
      }
    }, 50);
    return () => clearInterval(timer);
  }, [n, onDrawn]);

  const entityById = useMemo(
    () => new Map(project.entities.map((e) => [e.id, e] as const)),
    [project],
  );
  const open = (look?.place && entityById.get(look.place)) || null;
  const openId = open?.id ?? null;
  const by = look?.pin;
  const card =
    open &&
    namedAsPin(
      open,
      project.placements,
      by && look.map !== null ? { entityId: open.id, mapId: look.map, x: by[0], y: by[1] } : null,
    );
  const pins = useMemo<CanvasPins | undefined>(
    () =>
      tree.ocean
        ? {
            placements: project.placements,
            entityById,
            leads: pinsToMaps(project),
            opens: (id) => tree.byId.get(id)?.map.name,
            openId,
            onOpen: noop,
          }
        : undefined,
    [tree, project, entityById, openId],
  );
  const renderMap = useCallback<RenderMap>(
    (node, at) => (
      <MapShapes
        map={node.map}
        at={at}
        entityById={entityById}
        showGrid={null}
        onOpenRegion={noop}
      />
    ),
    [entityById],
  );

  return (
    <>
      {/* `inert`: neither mouse nor keys do anything. React 18 knows it as a plain attribute. */}
      <div ref={box} className="atlas-table__map" {...{ inert: "" }}>
        <AtlasCanvas
          tree={tree}
          view={shot.view}
          camera={shot.camera}
          glide={shot.glide}
          roam
          pins={pins}
          renderMap={renderMap}
        >
          <Hold map={leaflet} />
        </AtlasCanvas>
      </div>
      {card && <PlaceCard key={card.id} entity={card} />}
    </>
  );
}

/** What goes wrong here is told to the DM by the window's own wait, never to the table. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render = () => (this.state.failed ? null : this.props.children);
}

function Table() {
  const [project, setProject] = useState<AtlasProject | null>(null);
  const [message, setMessage] = useState<TableMessage | null>(null);
  const [origin] = useState(() => hostOrigin(window.location.search));
  const answer = useCallback(
    (ready: number) => {
      const said: TableReady = { ready };
      if (origin && window.parent !== window) window.parent.postMessage(said, origin);
    },
    [origin],
  );
  useEffect(() => {
    let gone = false;
    loadAtlasContent().then(
      (p) => !gone && setProject(p),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, []);
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (origin === null || e.origin !== origin || e.source !== window.parent) return;
      const said = readTableMessage(e.data);
      if (said) setMessage(said);
    };
    window.addEventListener("message", hear);
    answer(0);
    return () => window.removeEventListener("message", hear);
  }, [origin, answer]);
  return (
    <div className="atlas-table">
      {project && message && <TableMap project={project} message={message} onDrawn={answer} />}
    </div>
  );
}

const TablePage = () =>
  isPreview() ? (
    <Quiet>
      <Table />
    </Quiet>
  ) : (
    <NotFound />
  );

export default TablePage;
