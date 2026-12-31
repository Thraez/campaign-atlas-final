import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  useCallback,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
} from "react";
import { MapContainer, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { hasCredits } from "@/atlas/content/hasCredits";
import { hasDatedEntries } from "@/atlas/content/hasDatedEntries";
import { loadAtlasContent, loadSearchIndex, type SearchIndexEntry } from "@/atlas/content/loader";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import { logger } from "@/lib/logger";
import { getStorage } from "@/lib/safeStorage";
import type {
  AtlasProject,
  Entity,
  MapDocument,
  MapPlacement,
  Point,
  GridOverlay,
  Region,
} from "@/atlas/content/schema";
import { Button } from "@/components/ui/button";
import {
  Search,
  ArrowLeft,
  Compass,
  Grid3x3,
  CalendarClock,
  LayoutGrid,
  Ruler,
  Star,
  KeyRound,
  Map as MapIcon,
} from "lucide-react";
import { Link } from "react-router";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AtlasMinimap, minimapHeightFor } from "@/atlas/AtlasMinimap";
import { OceanBackground } from "@/atlas/ocean/OceanBackground";
import { SoundSettingsProvider } from "@/atlas/sound/SoundSettingsProvider";
import { SoundscapeLayer } from "@/atlas/sound/SoundscapeLayer";
import { SoundControl } from "@/atlas/sound/SoundControl";
import { atlasSounds, canSoundAt, type AtlasSounds } from "@/atlas/sound/resolveSoundscape";
import { OfflineMenu, OfflineStatus } from "@/atlas/OfflineStatus";
import { UpdateNotice } from "@/atlas/UpdateNotice";
import { MapNoticeDock } from "@/atlas/MapNoticeDock";
import { PhoneWelcome } from "@/atlas/PhoneWelcome";
import { arrivalZoom } from "@/atlas/canvas/arrivalZoom";
import { ViewToggleNotice } from "@/atlas/ViewToggleNotice";
import { creditOverlayBottomPx } from "@/atlas/noticeDockLayout";
import { setOfflineMap, type OfflineMap } from "@/pwa";
import { isDmToolsEnabled } from "@/atlas/dmTools";
import { SearchPalette } from "@/atlas/search/SearchPalette";
import { mapEntries } from "@/atlas/search/mapEntries";
import { currentEntries } from "@/atlas/search/currentEntries";
import { EntityPanel } from "@/atlas/entity/EntityPanel";
import { StorySheet } from "@/atlas/entity/StorySheet";
import { liftBy, sheetHeightPx, type SheetSize } from "@/atlas/entity/storySheetSizes";
import { ReadingPanelWelcome } from "@/atlas/entity/ReadingPanelWelcome";
import { pickStarters } from "@/atlas/entity/pickStarters";
import { insideOf, insideOfRegion, mapsToEnter, noteOfMap, spotsOf } from "@/atlas/story/inside";
import { InsideLists, insideBriefHeight } from "@/atlas/story/InsideLists";
import { whereIs } from "@/atlas/story/whereIs";
import { atlasName } from "@/atlas/content/atlasName";
import { MapCreditOverlay, activeMapCredits } from "@/atlas/map/MapCreditOverlay";
import { useHasDesktopAside } from "@/hooks/use-has-desktop-aside";
import { useLowScreen, usePhoneBar } from "@/hooks/use-phone-bar";
import { usePageTitle } from "@/hooks/use-page-title";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import { CalmModeToggle } from "@/atlas/CalmModeToggle";
import { PhoneBarTools } from "@/atlas/PhoneBarTools";
import { AtlasNavMenu } from "@/atlas/AtlasNavMenu";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { RulerLayer } from "@/atlas/ruler/RulerLayer";
import { ScaleBarController, type ScaleBarState } from "@/atlas/scale/ScaleBar";
import { serializeDeepLink, parseDeepLink } from "@/atlas/deepLink";
import { oceanPlacedBox, oceanReach } from "@/atlas/canvas/canvasGeometry";
import { resolveDeepLink } from "@/atlas/resolveDeepLink";
import { currentAddress } from "@/atlas/formerAddress";
import { pinOfEntry, pushViewerSearch, replaceViewerSearch } from "@/atlas/viewerHistory";
import { WrappedWorld } from "@/atlas/map/WrappedWorld";
import type { PinWays } from "@/atlas/map/PlacementMarkers";
import { MapShapes } from "@/atlas/map/MapShapes";
import { Held, useSettledMap } from "@/atlas/map/settledMap";
import { atlasToLatLng } from "@/atlas/map/coords";
import { centroid } from "@/atlas/geometry/polygon";
import { hasScale } from "@/atlas/map/geometry";
import { whenMapHasSize } from "@/atlas/map/whenMapHasSize";
import { seenMaps } from "@/atlas/visited/seenMaps";
import { useVisitedPlaces } from "@/atlas/visited/useVisitedPlaces";
import { selectWanderTarget } from "@/atlas/wander/selectWanderTarget";
import { discoveryMeter } from "@/atlas/wander/discoveryMeter";
import { WanderControl } from "@/atlas/wander/WanderControl";
import { createPortal } from "react-dom";
import { HoverPeekCard, PEEK_OPENS_HEIGHT } from "@/atlas/peek/HoverPeekCard";
import { ClosePeekOnZoom } from "@/atlas/peek/ClosePeekOnZoom";
import { usePeekController, type PeekFrom } from "@/atlas/peek/usePeekController";
import { resolvePeekEntityId } from "@/atlas/peek/resolvePeekEntityId";
import { FlatCRS } from "@/atlas/map/flatCRS";
import {
  AtlasCanvas,
  type CanvasCamera,
  type CanvasCameraState,
  type CanvasPins,
  type PressedPin,
  type RenderMap,
} from "@/atlas/canvas/AtlasCanvas";
import { apply, invert, scaleOf } from "@/atlas/canvas/matrix";
import { placeInView, viewToScreen } from "@/atlas/canvas/scene";
import { namedAsPin, pinNamesOf, type PinSpot } from "@/atlas/pins/pinName";
import { pinsToMaps } from "@/atlas/pins/rank";
import { pinDiscoveryClass } from "@/atlas/wander/pinDiscoveryClass";
import { buildMapTree, worldTurn, type MapTree } from "@/atlas/ocean/mapTree";
import type { TreeView } from "@/atlas/ocean/zoomHandoff";
import { holdsMiddle } from "@/atlas/canvas/viewAfterPan";
import { MapBreadcrumb } from "@/atlas/map/MapBreadcrumb";
import { creditsForView } from "@/atlas/map/viewCredits";

import { PinLegend, PinLegendList } from "@/atlas/pins/PinLegend";
import { FitMapOnOpen } from "@/atlas/map/FitMapOnOpen";

function MapController({
  flyTo,
}: {
  flyTo: { x: number; y: number; height: number; zoom?: number } | null;
}) {
  const map = useMap();
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    if (!flyTo) return;
    const [lat, lng] = atlasToLatLng(flyTo.x, flyTo.y, flyTo.height);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    // A zero-size (hidden) map would make Leaflet project to NaN and throw.
    return whenMapHasSize(map, () => {
      const targetZoom =
        flyTo.zoom != null && Number.isFinite(flyTo.zoom)
          ? flyTo.zoom
          : Math.max(map.getZoom(), -1);
      if (reduceMotion) {
        map.setView([lat, lng], targetZoom, { animate: false });
      } else {
        map.flyTo([lat, lng], targetZoom, { duration: 0.6 });
      }
    });
  }, [flyTo, map, reduceMotion]);
  return null;
}

function ViewSyncController({
  mapId,
  mapHeight,
  onViewChange,
}: {
  mapId: string;
  mapHeight: number;
  onViewChange: (cx: number, cy: number, cz: number) => void;
}) {
  const map = useMap();
  useEffect(() => {
    const update = () => {
      const c = map.getCenter();
      onViewChange(c.lng, mapHeight - c.lat, map.getZoom());
    };
    map.on("moveend", update);
    map.on("zoomend", update);
    return () => {
      map.off("moveend", update);
      map.off("zoomend", update);
    };
  }, [map, mapId, mapHeight, onViewChange]);
  return null;
}

function FitBoundsController({
  mapWidth,
  mapHeight,
  fitRef,
}: {
  mapWidth: number;
  mapHeight: number;
  fitRef: MutableRefObject<(() => void) | null>;
}) {
  const map = useMap();
  const reduceMotion = useReduceMotion();

  // Keep the reset-view callback current after every render in which deps change
  useLayoutEffect(() => {
    fitRef.current = () => {
      map.fitBounds(
        [
          [0, 0],
          [mapHeight, mapWidth],
        ],
        { animate: !reduceMotion, duration: 0.5 },
      );
    };
    return () => {
      fitRef.current = null;
    };
  }, [map, mapHeight, mapWidth, fitRef, reduceMotion]);

  return null;
}

function MaxBoundsController({
  mapId,
  mapWidth,
  mapHeight,
  wrapX,
}: {
  mapId: string;
  mapWidth: number;
  mapHeight: number;
  wrapX?: boolean;
}) {
  const map = useMap();
  useEffect(() => {
    if (wrapX) {
      // Horizontal scrolling is intentional on wrap maps; clear any bounds.
      map.setMaxBounds(undefined);
      return;
    }
    const pad = Math.max(mapWidth, mapHeight) * 0.1;
    map.options.maxBoundsViscosity = 0.75;
    map.setMaxBounds([
      [-pad, -pad],
      [mapHeight + pad, mapWidth + pad],
    ]);
  }, [mapId, mapWidth, mapHeight, wrapX, map]);
  return null;
}

interface ViewerState {
  project: AtlasProject;
  /** The map tree (R-30). `tree.ocean` is set for v2 output only. */
  tree: MapTree;
}

type FlyTarget = { x: number; y: number; height: number; zoom?: number };

const OCEAN_KEY = "ocean";
const viewKeyOf = (mapId: string | null) => (mapId === null ? OCEAN_KEY : `map:${mapId}`);

/** The `resolveDeepLink` option for v2 output: the ocean's height and the ids the tree can show. */
const oceanOption = (tree: MapTree) =>
  tree.ocean
    ? {
        height: tree.ocean.height,
        reach: oceanReach(tree),
        isMap: (id: string) => tree.byId.has(id),
      }
    : undefined;

/** The `c=` this output writes: its own campaign on v2, nothing on v1 (R-35). */
const campaignOf = (d: ViewerState) => (d.tree.ocean ? (d.project.campaign?.id ?? null) : null);

/** The one notice a link into another campaign, or to something this output lacks, gets. Fixed text. */
// The same words for a hidden thing and one that never was: it must not tell them apart.
const NOT_FOUND_NOTICE =
  "That link leads to something this atlas doesn't show. Here is the map instead.";

/** The local picker (R-34), on its default port. Only offered on a local host. */
const PICKER_PORT = 4300;
const isLocalHost = (h: string) => h === "localhost" || h === "127.0.0.1";

const isMac = typeof navigator !== "undefined" && /Mac|iP(hone|ad|od)/.test(navigator.platform);

/** Where the keyboard goes when a story closes: its pin, else the map. */
const mapFocusTarget = () =>
  // Not one of a map beside this one, nor one that a map lies over.
  [...document.querySelectorAll<HTMLElement>("#atlas-main .atlas-viewer-pin--active")].find(
    (pin) => !pin.closest('[aria-hidden="true"], .is-unseen'),
  ) ?? document.querySelector<HTMLElement>("#atlas-main .leaflet-container");

/** Zoom to keep when flying within the view on screen (as v1's flyTo does). */
const keepZoom = (vc: { zoom: number } | null, map: MapDocument | undefined) =>
  Math.max(vc?.zoom ?? -Infinity, arrivalZoom(map) - 1);

/** A fly target (a point in the view's own pixels) as a canvas camera. */
function cameraAt(t: FlyTarget, fallbackZoom: number): CanvasCameraState {
  return { center: [t.x, t.y], zoom: t.zoom ?? fallbackZoom };
}

const NO_SOUNDS: AtlasSounds = { places: [], ocean: null };

/** How far a map lies turned on the canvas, in degrees. */
const turnOf = (tree: MapTree, mapId: string | null | undefined) => {
  const node = mapId ? tree.byId.get(mapId) : undefined;
  return node ? worldTurn(tree, node) : 0;
};

/**
 * The camera moved so that its centre shows above a story sheet of this height: straight down the
 * screen, whichever way the view lies turned.
 */
const lifted = (c: CanvasCameraState, size: SheetSize, turn: number): CanvasCameraState => {
  const by = liftBy(size, window.innerHeight, c.zoom);
  const rad = (turn * Math.PI) / 180;
  return {
    ...c,
    center: [c.center[0] + by * Math.sin(rad), c.center[1] + by * Math.cos(rad)],
  };
};

/** Room a pin keeps above the sheet that opens for it. */
const SHEET_GAP_PX = 48;

/**
 * v2, on a phone: the camera to go to when a sheet of this height would cover
 * the story's spot, or null when it is in the clear. `turn`: how far the view lies turned.
 */
function clearOfSheet(
  size: SheetSize,
  spot: Point,
  vc: { x: number; y: number; zoom: number },
  turn: number,
): CanvasCameraState | null {
  const height = document.getElementById("atlas-main")?.clientHeight ?? 0;
  if (height === 0) return null;
  const camera = { center: [vc.x, vc.y] as Point, zoom: vc.zoom, turn };
  const toScreen = viewToScreen(camera, { width: 0, height });
  // A full sheet leaves no map to show it on: as at half, for when it is folded.
  const sheet = sheetHeightPx(size === "full" ? "half" : size, window.innerHeight);
  const over = apply(toScreen, spot)[1] - (height - sheet - SHEET_GAP_PX);
  if (over <= 0) return null;
  return { center: apply(invert(toScreen), [0, height / 2 + over]), zoom: vc.zoom };
}

/** Sea between the lowest land and the welcome card, and above the highest one. */
const WELCOME_GAP_PX = 24;
/** A smaller move isn't worth it, and would leave the view close enough to the fit to be asked for again. */
const WELCOME_MIN_MOVE_PX = 4;

/**
 * The fitted ocean on a phone, moved so that the welcome card lies over the sea and not over a
 * land, as far as there is sea: up, or to the right of a card in the left half (a phone on its side). Null when it is in the clear, or not the fit.
 */
function clearOfWelcome(tree: MapTree, c: CanvasCameraState): CanvasCameraState | null {
  const main = document.getElementById("atlas-main");
  const card = main?.querySelector(".atlas-welcome");
  const lands = oceanPlacedBox(tree);
  if (!main || !card || !lands) return null;
  const px = 2 ** c.zoom;
  const off = [
    c.center[0] - (lands.minX + lands.maxX) / 2,
    c.center[1] - (lands.minY + lands.maxY) / 2,
  ];
  if (Math.hypot(...off) * px > 2) return null;
  const yOf = (y: number) => main.clientHeight / 2 + (y - c.center[1]) * px;
  const [at, box] = [card.getBoundingClientRect(), main.getBoundingClientRect()];
  const half = main.clientWidth / 2;
  if (at.right - box.left < half) {
    const reach = ((lands.maxX - lands.minX) / 2) * px;
    const right = Math.min(
      at.right - box.left + WELCOME_GAP_PX - (half - reach),
      half - reach - WELCOME_GAP_PX,
    );
    return right >= WELCOME_MIN_MOVE_PX
      ? { ...c, center: [c.center[0] - right / px, c.center[1]] }
      : null;
  }
  const by = Math.min(
    yOf(lands.maxY) + WELCOME_GAP_PX - (at.top - box.top),
    yOf(lands.minY) - WELCOME_GAP_PX,
  );
  return by >= WELCOME_MIN_MOVE_PX ? { ...c, center: [c.center[0], c.center[1] + by / px] } : null;
}

/**
 * The campaign's name in the top bar. A label, not a picker: a campaign site can't switch
 * campaigns. It links to the local picker (R-34) only on a local host; the check is the
 * hostname alone, so nothing in a deployed build can turn it on.
 */
function CampaignChip({ name }: { name: string }) {
  const host = typeof window === "undefined" ? "" : window.location.hostname;
  const cls =
    "shrink-0 max-w-[9rem] sm:max-w-[14rem] truncate rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs text-muted-foreground";
  return isLocalHost(host) ? (
    <a
      className={`${cls} hover:text-foreground`}
      href={`${window.location.protocol}//${host}:${PICKER_PORT}/`}
      title="Choose another campaign (local)"
      data-campaign-chip=""
    >
      {name}
    </a>
  ) : (
    <span className={cls} data-campaign-chip="">
      {name}
    </span>
  );
}

export default function AtlasViewer() {
  const [data, setData] = useState<ViewerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null: the ocean (v2 output), or nothing yet.
  const [activeMapId, setActiveMapIdState] = useState<string | null>(null);
  const activeMapIdRef = useRef<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const reduceMotion = useReduceMotion();
  // What stands round the canvas goes over to a map one has zoomed into once the map stands still.
  const {
    chromeId,
    behind,
    handedOver,
    now: chromeNow,
    watch: watchSettled,
  } = useSettledMap(activeMapId, mainRef, reduceMotion);
  // The rest of the page (the trail, the panel) right after a handoff, not in it (R-123).
  const lateMapId = useDeferredValue(activeMapId);
  const pageMapId = behind ? lateMapId : activeMapId;
  const still = pageMapId !== activeMapId;
  const setActiveMapId = useCallback(
    (id: string | null, byZoom = false) => {
      if (byZoom) handedOver(activeMapIdRef.current);
      else chromeNow();
      activeMapIdRef.current = id;
      setActiveMapIdState(id);
    },
    [handedOver, chromeNow],
  );
  // v2: where the canvas looks, and the last camera of each view the user left.
  const [camera, setCamera] = useState<CanvasCamera>("fit");
  // P-06: bumped with a crumb or Reset so the canvas glides there.
  const [glide, setGlide] = useState(0);
  const viewMemory = useRef(new Map<string, CanvasCameraState>());
  const [openId, setOpenId] = useState<string | null>(null);
  /** The pin the open story was reached through: its name is on the card. */
  const [openPin, setOpenPin] = useState<PinSpot | null>(null);
  // v2: a link named another campaign or something this output doesn't have (R-35).
  const [notFound, setNotFound] = useState(false);
  const [flyTarget, setFlyTarget] = useState<FlyTarget | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Search index is deliberately NOT part of the initial load — it's fetched
  // lazily on first search-open so players who never search never pay for it.
  // The ref dedupes: once a fetch has started, later opens reuse its result
  // (or, while in flight, await the same promise) instead of re-fetching.
  const [searchIndex, setSearchIndex] = useState<SearchIndexEntry[] | null>(null);
  const searchIndexRequestRef = useRef<Promise<void> | null>(null);
  // The bottom sheet renders the entity panel at *every* viewport below the
  // desktop-aside breakpoint (1024px) — not just mobile. Otherwise tablets
  // sit in a dead zone where neither the aside nor the sheet is mounted.
  const hasDesktopAside = useHasDesktopAside();
  const phoneBarQuery = usePhoneBar();
  const lowScreen = useLowScreen();
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  /** How tall the story stands below the desktop width (R-78). */
  const [sheetSize, setSheetSize] = useState<SheetSize>("half");
  const [showGrid, setShowGrid] = useState<boolean | null>(null); // null = use map default
  const [rulerOn, setRulerActive] = useState(false);
  // Aside expanded/collapsed state, persisted across reloads so a DM who
  // prefers the full-width map keeps it that way.
  const [asideExpanded, setAsideExpanded] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return getStorage()?.getItem("atlas.viewer.asidePinned") !== "false";
  });
  const toggleAside = (expanded: boolean) => {
    setAsideExpanded(expanded);
    getStorage()?.setItem("atlas.viewer.asidePinned", String(expanded));
  };
  // A story opened while the panel is collapsed would show nowhere: bring the
  // panel back for it, and leave the saved choice as it is.
  useEffect(() => {
    if (openId) setAsideExpanded(true);
  }, [openId]);

  const [viewCenter, setViewCenter] = useState<{ x: number; y: number; zoom: number } | null>(null);
  const viewCenterRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  /** The address that was opened named a centre: a shared view is shown as it was shared. */
  const linkedCentre = useRef(false);
  const fitMapRef = useRef<(() => void) | null>(null);
  const [scaleBar, setScaleBar] = useState<ScaleBarState | null>(null);
  const onScaleBar = useCallback((next: ScaleBarState | null) => {
    // It may not cost the zoom a frame, and a handoff changes nothing but the last decimals.
    startTransition(() =>
      setScaleBar((b) =>
        b && next && b.label === next.label && Math.abs(b.barWidth - next.barWidth) < 0.5
          ? b
          : next,
      ),
    );
  }, []);

  const handleViewChange = useCallback((cx: number, cy: number, cz: number) => {
    const vc = { x: cx, y: cy, zoom: cz };
    viewCenterRef.current = vc;
    // Only the address waits for this: it may not cost the zoom a frame (R-123).
    startTransition(() => setViewCenter(vc));
  }, []);

  // The viewer's own path, and the query string it last wrote or applied.
  // Back from the viewer to another page, or Back over an in-page `#` link,
  // fires popstate too; neither should re-apply (or rewrite) the viewer URL.
  const viewerPathRef = useRef(typeof window === "undefined" ? "" : window.location.pathname);
  const shownSearchRef = useRef<string | null>(null);

  // Keep URL in sync with viewport (replace — no new Back entries for pan/zoom)
  const urlReady = data !== null && (activeMapId !== null || data.tree.ocean !== null);
  useEffect(() => {
    if (!urlReady || window.location.pathname !== viewerPathRef.current) return;
    // The newest, which the state (what this effect waits for) may be behind on.
    const at = viewCenterRef.current;
    replaceViewerSearch(
      serializeDeepLink({
        campaign: campaignOf(data),
        mapId: activeMapId,
        entityId: openId,
        center: at ? { x: at.x, y: at.y } : null,
        zoom: at?.zoom ?? null,
      }),
      openPin?.entityId === openId ? openPin : null,
    );
    shownSearchRef.current = window.location.search;
  }, [data, urlReady, activeMapId, openId, openPin, viewCenter]);

  // Load and Back/Forward read the viewport at call time, not at render.
  const hasDesktopAsideRef = useRef(hasDesktopAside);
  useLayoutEffect(() => {
    hasDesktopAsideRef.current = hasDesktopAside;
  }, [hasDesktopAside]);

  /** Show what the current URL names: one rule for load and Back/Forward (resolveDeepLink). */
  const applyUrl = useCallback(
    ({ project, tree }: ViewerState, currentMapId: string | null) => {
      let link = parseDeepLink(window.location.search);
      // v2: `c` is a check, not a switch. Another campaign's id, an entity this output doesn't
      // hold, or without one a map it doesn't, opens the ocean fitted with the same notice and
      // drops every other param, whatever the id is or whether it exists elsewhere (R-35: no oracle).
      const missing =
        !!tree.ocean &&
        ((link.campaign != null &&
          project.campaign != null &&
          link.campaign !== project.campaign.id) ||
          (link.entityId == null
            ? link.mapId != null && !tree.byId.has(link.mapId)
            : !project.entities.some((e) => e.id === link.entityId)));
      setNotFound(missing);
      // A place this output has, on a map it doesn't: the place opens where it is now (R-125).
      if (!missing && tree.ocean && link.mapId != null && !tree.byId.has(link.mapId)) {
        link = { ...link, mapId: null, center: null, zoom: null };
        replaceViewerSearch(serializeDeepLink({ ...link, campaign: project.campaign?.id ?? null }));
      }
      if (missing) {
        link = { campaign: null, mapId: null, entityId: null, center: null, zoom: null };
        replaceViewerSearch(serializeDeepLink({ campaign: project.campaign?.id ?? null, ...link }));
      }
      shownSearchRef.current = window.location.search;
      const r = resolveDeepLink(
        link,
        { maps: project.maps, placements: spotsOf(project) },
        {
          currentMapId,
          defaultMapId: project.worlds[0]?.defaultMapId ?? project.maps[0]?.id ?? null,
          hasDesktopAside: hasDesktopAsideRef.current,
          ocean: oceanOption(tree),
        },
      );
      setActiveMapId(r.mapId);
      setOpenId(r.openId);
      setOpenPin(pinOfEntry());
      setMobilePanelOpen(r.openSheet);
      if (r.openSheet) setSheetSize("half");
      if (!tree.ocean) {
        if (r.fly) setFlyTarget(r.fly);
        return;
      }
      // v2: the camera is the canvas's. Same view and no point named: leave it where it is.
      const sameView = r.mapId === currentMapId;
      linkedCentre.current = !!(r.fly && link.center);
      if (r.fly) {
        const flyMap = project.maps.find((m) => m.id === r.mapId);
        const at = cameraAt(
          r.fly,
          sameView ? keepZoom(viewCenterRef.current, flyMap) : arrivalZoom(flyMap),
        );
        // A centre in the link is where the map was, sheet and all: keep it.
        const cam = r.openSheet && !link.center ? lifted(at, "half", turnOf(tree, r.mapId)) : at;
        setCamera(cam);
        handleViewChange(cam.center[0], cam.center[1], cam.zoom);
      } else if (!sameView || missing || link.center) {
        // The last: a centre on no sea of this ocean (`resolveDeepLink`).
        setCamera("fit");
        setViewCenter(null);
        viewCenterRef.current = null;
      }
    },
    [setActiveMapId, handleViewChange],
  );

  /** Takes a hover card away; the controller comes further down. */
  const dismissPeekRef = useRef(() => {});

  // Back navigation: restore entity/map when the user presses Back
  const popStateHandler = useCallback(() => {
    if (!data || window.location.pathname !== viewerPathRef.current) return;
    if (window.location.search === shownSearchRef.current) {
      // The same address, but maybe another pin of the note. An in-page `#` link has no state.
      if (window.history.state) setOpenPin(pinOfEntry());
      return;
    }
    dismissPeekRef.current();
    applyUrl(data, activeMapId);
  }, [data, activeMapId, applyUrl]);

  useEffect(() => {
    window.addEventListener("popstate", popStateHandler);
    return () => window.removeEventListener("popstate", popStateHandler);
  }, [popStateHandler]);

  // Extracted so a failed load can be retried in place (Try again button,
  // or auto-retry on the `online` event) without a full page reload.
  const attemptLoad = useCallback(() => {
    loadAtlasContent(true)
      .then(async (project) => {
        // A link from before a note or map got another id (R-107).
        const now = await currentAddress(project, window.location.search);
        if (now !== null) replaceViewerSearch(now);
        setError(null);
        const loaded = { project, tree: buildMapTree(project) };
        setData(loaded);
        applyUrl(loaded, null);
      })
      .catch((e: Error) => setError(e.message));
  }, [applyUrl]);

  useEffect(() => {
    attemptLoad();
  }, [attemptLoad]);

  const retryLoad = useCallback(() => {
    setError(null);
    attemptLoad();
  }, [attemptLoad]);

  // Auto-retry once when connectivity returns — only bound while an error
  // is showing, so it can't loop or fire once the load has succeeded.
  useEffect(() => {
    if (!error) return;
    window.addEventListener("online", retryLoad);
    return () => window.removeEventListener("online", retryLoad);
  }, [error, retryLoad]);

  const mapAt = (id: string | null): MapDocument | undefined =>
    data?.tree.ocean
      ? id !== null
        ? data.tree.byId.get(id)?.map
        : undefined
      : data?.project.maps.find((m) => m.id === id);
  /** The map in view; the one the page has caught up with; the one the chrome is about. */
  const activeMap = mapAt(activeMapId);
  const pageMap = mapAt(pageMapId);
  const chromeMap = mapAt(chromeId);
  const isV2 = !!data?.tree.ocean;
  // The ocean and a map with no scale have nothing to measure by: the ruler waits.
  const canMeasure = hasScale(activeMap?.scale);
  const rulerActive = rulerOn && canMeasure;
  usePageTitle(data ? (pageMap?.name ?? (isV2 ? "Ocean" : undefined)) : undefined);
  // R-38: v2 on a phone: breadcrumb and search on one bar, the rest in the menu.
  const phoneBar = isV2 && phoneBarQuery;
  const viewOf = (map: MapDocument | undefined): TreeView =>
    map ? { kind: "map", mapId: map.id } : { kind: "ocean" };
  const view = viewOf(activeMap);
  const pageView = viewOf(pageMap);
  const sounds = useMemo(() => (data ? atlasSounds(data.tree) : NO_SOUNDS), [data]);
  const hasSounds = sounds.places.length > 0 || sounds.ocean !== null;
  // The offline menu and banner describe what is stored for this map.
  const offlineMap: OfflineMap | null = useMemo(() => {
    // On the ocean, the maps that lie on it are on screen.
    const maps = pageMap ? [pageMap] : data?.tree.ocean ? data.tree.roots.map((r) => r.map) : [];
    if (maps.length === 0) return null;
    // The ocean shows the small copies; a map its whole pictures, with their copies under them.
    const layerSrcs = maps.flatMap((m) =>
      m.layers.flatMap((l) => (!l.small ? [l.src] : pageMap ? [l.src, l.small] : [l.small])),
    );
    const tint = pageMap ? pageMap.tint : data?.tree.ocean?.tint;
    if (tint) layerSrcs.push(tint.src, ...(tint.grain ? [tint.grain.src] : []));
    return { key: [pageMap?.id ?? "", ...layerSrcs].join("\n"), layerSrcs };
  }, [pageMap, data]);
  useEffect(() => setOfflineMap(offlineMap), [offlineMap]);
  const placementsOnMap: MapPlacement[] = useMemo(
    () =>
      data && chromeMap ? data.project.placements.filter((p) => p.mapId === chromeMap.id) : [],
    [data, chromeMap],
  );
  const entityById = useMemo(() => {
    const m = new Map<string, Entity>();
    data?.project.entities.forEach((e) => m.set(e.id, e));
    return m;
  }, [data]);

  // v1: the first world's. v2: the world of the map in view, on the ocean every world's.
  const { credits: worldCredits, assetCredits: worldAssetCredits } = useMemo(
    () => (data ? creditsForView(data.project, chromeMap ?? null) : {}),
    [data, chromeMap],
  );
  const worldName = data?.project.worlds[0]?.name ?? "Atlas";
  /** The loaded atlas's own name: its campaign in a v2 build, else its world. */
  const siteName = data ? atlasName(data.project) : worldName;
  /** What the toolbar and panel call the atlas: the campaign in v2, as `siteName`. */
  const titleName = isV2 ? siteName : worldName;

  /** A few entries to offer in the reading panel before anything is opened. */
  const starterEntries = useMemo(() => {
    if (!data) return [];
    const placed = new Set(data.project.placements.map((p) => p.entityId));
    const starters = pickStarters(data.project.entities, (id) => placed.has(id));
    // The story of the map in view comes first.
    const about = pageMap && noteOfMap(data.project, pageMap);
    return about ? [about, ...starters.filter((e) => e.id !== about.id)] : starters;
  }, [data, pageMap]);
  const insideOpen = useMemo(() => {
    const e = openId ? entityById.get(openId) : undefined;
    return data && e ? insideOf(data.project, e) : undefined;
  }, [data, entityById, openId]);
  /** The open story: its note, its spots, where it is, and the maps it leads to besides the one in view. */
  const openEntity_ = openId ? (entityById.get(openId) ?? null) : null;
  /** A story lies over the bottom of the map, on a phone or tablet. */
  const sheetOpen = !hasDesktopAside && mobilePanelOpen && !!openEntity_;
  /** The same under the name of its pin, for what shows it. */
  const openStory = useMemo(
    () =>
      data && openEntity_ ? namedAsPin(openEntity_, data.project.placements, openPin) : openEntity_,
    [data, openEntity_, openPin],
  );
  const openPlacements = useMemo(
    () =>
      data && openEntity_ ? spotsOf(data.project).filter((p) => p.entityId === openEntity_.id) : [],
    [data, openEntity_],
  );
  const openWhere = useMemo(
    () => (data && openEntity_ ? whereIs(data.project, openEntity_) : null),
    [data, openEntity_],
  );
  const openMaps = useMemo(
    () =>
      data && openEntity_
        ? mapsToEnter(data.project, openEntity_).filter((m) => m.id !== pageMapId)
        : undefined,
    [data, openEntity_, pageMapId],
  );
  const showCredits = !!data && hasCredits(data.project);
  /** Layer credits in the corner above the minimap; the notice dock clears them. */
  const mapCreditCount = activeMapCredits(chromeMap, worldAssetCredits, worldCredits).length;

  const { visited, mark: markVisitedEntity } = useVisitedPlaces();

  const pointerFine =
    typeof window !== "undefined" && !!window.matchMedia?.("(pointer: fine)").matches;
  /** The maps that the pins of a note open, on the map its card came up on: without one, the one in view. */
  const opensOf = useCallback(
    (id: string, { mapId }: PeekFrom) => {
      const at = mapId ?? activeMapId;
      return (data?.project.placements ?? []).flatMap((p) =>
        p.entityId === id && p.mapId === at && p.opensMapId ? [p.opensMapId] : [],
      );
    },
    [data, activeMapId],
  );
  const peekExtraHeight = useCallback(
    (id: string, from: PeekFrom) => {
      // For a map one line, not what is inside, so the map stays in view.
      if (from.frame) return 0;
      const e = entityById.get(id);
      const line = opensOf(id, from).length > 0 ? PEEK_OPENS_HEIGHT : 0;
      return data && e ? insideBriefHeight(insideOf(data.project, e)) + line : 0;
    },
    [data, entityById, opensOf],
  );
  const peekCtl = usePeekController({ pointerFine, extraHeight: peekExtraHeight });

  // Read through a ref so the callback stays the same object while the peek
  // opens and closes; a new one would re-render every pin on the map.
  const peekEnterRef = useRef(peekCtl.onTriggerEnter);
  useLayoutEffect(() => {
    peekEnterRef.current = peekCtl.onTriggerEnter;
  }, [peekCtl.onTriggerEnter]);
  const showPeek = useCallback((id: string, ev: MouseEvent, from: PeekFrom) => {
    const r = {
      top: ev.clientY,
      bottom: ev.clientY + 1,
      left: ev.clientX,
      right: ev.clientX + 1,
      width: 1,
      height: 1,
    } as DOMRect;
    peekEnterRef.current(id, r, undefined, from);
  }, []);
  const onPinPeek = useCallback(
    (id: string, ev: MouseEvent, mapId?: string, pin?: PinSpot) => showPeek(id, ev, { mapId, pin }),
    [showPeek],
  );
  /** The story card of a map on the ocean or in this one (ux-flows p1). Without a story: only its name. */
  const { onTriggerLeave: onPeekLeave } = peekCtl;
  const onFrameHover = useCallback(
    (mapId: string | null, ev?: MouseEvent) => {
      if (!mapId || !ev) return onPeekLeave();
      if (!data || rulerActive) return;
      const map = data.tree.byId.get(mapId)?.map;
      const about = map && noteOfMap(data.project, map);
      if (!about?.summary) return;
      showPeek(about.id, ev, { frame: true });
    },
    [data, rulerActive, showPeek, onPeekLeave],
  );
  // Turning the ruler on unbinds region handlers mid-hover, so no mouseout comes.
  const { dismiss: dismissPeek } = peekCtl;
  useLayoutEffect(() => {
    dismissPeekRef.current = dismissPeek;
  }, [dismissPeek]);
  useEffect(() => {
    if (rulerActive) dismissPeek();
  }, [rulerActive, dismissPeek]);

  /**
   * v2: show `next` at `cam` ("memory": where the user left that view, else
   * fitted). `push` adds a Back entry: a handoff, a click into a map, a crumb;
   * panning and zooming inside a view only replace it (the sync effect above).
   */
  const goView = useCallback(
    (
      next: TreeView,
      cam: CanvasCamera | "memory",
      push: boolean,
      entityId = openId,
      byZoom = false,
      through = openPin,
    ) => {
      const mapId = next.kind === "map" ? next.mapId : null;
      const kept = cam === "memory" ? viewMemory.current.get(viewKeyOf(mapId)) : undefined;
      // A copy: the canvas takes the very camera it reported for no request.
      const c = cam === "memory" ? (kept ? { ...kept } : "fit") : cam;
      const vc = c === "fit" ? null : { x: c.center[0], y: c.center[1], zoom: c.zoom };
      if (push) {
        pushViewerSearch(
          serializeDeepLink({
            campaign: data ? campaignOf(data) : null,
            mapId,
            entityId,
            center: vc ? { x: vc.x, y: vc.y } : null,
            zoom: vc?.zoom ?? null,
          }),
          through?.entityId === entityId ? through : null,
        );
      }
      shownSearchRef.current = window.location.search;
      setNotFound(false);
      setActiveMapId(mapId, byZoom);
      setCamera(c);
      setViewCenter(vc);
      viewCenterRef.current = vc;
    },
    [data, openId, openPin, setActiveMapId],
  );

  /** The map has been moved by hand: the ocean's view is no longer the page's to move clear of the welcome. */
  const moved = useRef(false);
  /** The zooms the view was moved clear of the welcome at, on a screen of this size: once each. */
  const cleared = useRef({ size: "", zooms: new Set<string>() });
  const onMovedByHand = useCallback(() => {
    moved.current = true;
  }, []);
  /**
   * v2: the canvas reports the camera of the view on screen; remember it per view. Not one that has
   * been dragged off its map: a crumb back to that map would show the ground beside it.
   */
  const onCanvasCamera = useCallback(
    (c: CanvasCameraState) => {
      const mapId = activeMapIdRef.current;
      const box = document.getElementById("atlas-main");
      const size = { width: box?.clientWidth ?? 0, height: box?.clientHeight ?? 0 };
      const holds =
        !data ||
        mapId === null ||
        holdsMiddle(
          data.tree,
          { kind: "map", mapId },
          { ...c, turn: turnOf(data.tree, mapId) },
          size,
        );
      if (holds) viewMemory.current.set(viewKeyOf(mapId), c);
      else viewMemory.current.delete(viewKeyOf(mapId));
      // Also when the canvas fits the ocean anew because the screen has changed.
      const clear =
        !moved.current && !linkedCentre.current && data?.tree.ocean && mapId === null
          ? clearOfWelcome(data.tree, c)
          : null;
      const screenSize = `${size.width}x${size.height}`;
      if (cleared.current.size !== screenSize) {
        cleared.current = { size: screenSize, zooms: new Set() };
      }
      const zoomKey = c.zoom.toFixed(2);
      if (clear && !cleared.current.zooms.has(zoomKey)) {
        cleared.current.zooms.add(zoomKey);
        setCamera({ ...clear, asFit: true });
      }
      // The canvas is there already: the page follows when it has time (R-123).
      else startTransition(() => setCamera(c));
      handleViewChange(c.center[0], c.center[1], c.zoom);
    },
    [data, handleViewChange],
  );
  const onCanvasViewChange = useCallback(
    (next: TreeView, c: CanvasCameraState, byPan?: boolean) => {
      // Dragged away from, if only by its open sea: its crumb shows that map again.
      if (byPan) viewMemory.current.delete(viewKeyOf(activeMapIdRef.current));
      goView(next, c, true, undefined, true);
    },
    [goView],
  );
  const onCanvasEnterMap = useCallback(
    (id: string) => goView({ kind: "map", mapId: id }, "fit", true),
    [goView],
  );

  /** Put a placement's spot in view (a pin's "show on map", wander). v1 flies, v2 sets the camera. */
  const showPlacement = useCallback(
    (p: { mapId: string; x: number; y: number }, push: boolean) => {
      const m = data?.project.maps.find((mm) => mm.id === p.mapId);
      if (!data || !m) return;
      if (!data.tree.ocean) {
        setActiveMapId(p.mapId);
        setFlyTarget({ x: p.x, y: p.y, height: m.height });
        return;
      }
      if (!data.tree.byId.has(p.mapId)) return;
      const same = activeMapIdRef.current === p.mapId;
      const at = cameraAt(
        { x: p.x, y: p.y, height: m.height },
        same ? keepZoom(viewCenterRef.current, m) : arrivalZoom(m),
      );
      const cam = hasDesktopAside ? at : lifted(at, "peek", turnOf(data.tree, p.mapId));
      // A spot on the map already in view is a pan: replace. Another map is a step: push.
      goView({ kind: "map", mapId: p.mapId }, cam, push && !same);
    },
    [data, goView, setActiveMapId, hasDesktopAside],
  );

  /**
   * The side panel's focus: opening or closing a story there takes away the button that was
   * pressed. Where it goes once the panel has changed, and the row of the list it came from.
   */
  const panelFocus = useRef<(() => HTMLElement | null) | null>(null);
  const openedFromRow = useRef<string | null>(null);
  useEffect(() => {
    const to = panelFocus.current;
    panelFocus.current = null;
    const at = document.activeElement;
    if (to && (!at || at === document.body)) to()?.focus({ preventScroll: true });
  }, [openId]);

  /** The pin the open story came from, when one pressed it on the v2 canvas. */
  const pressedPin = useRef<PressedPin | null>(null);
  /** v2: where a spot of any map lies in the view on screen, with what it takes to place that. */
  const spotInView = useCallback(
    (p: { mapId: string; x: number; y: number }) => {
      const mapId = activeMapIdRef.current;
      const vc = viewCenterRef.current;
      const place =
        data && placeInView(data.tree, mapId ? { kind: "map", mapId } : { kind: "ocean" }, p.mapId);
      if (!data || !place || !vc) return null;
      return { at: apply(place, [p.x, p.y]), vc, turn: turnOf(data.tree, mapId) };
    },
    [data],
  );

  const spotOnScreen = useCallback(
    (p: { mapId: string; x: number; y: number }) => {
      const spot = spotInView(p);
      const box = document.getElementById("atlas-main");
      if (!spot || !box) return false;
      const { vc, turn, at } = spot;
      const size = { width: box.clientWidth, height: box.clientHeight };
      const [x, y] = apply(viewToScreen({ center: [vc.x, vc.y], zoom: vc.zoom, turn }, size), at);
      return x >= 0 && y >= 0 && x <= size.width && y <= size.height;
    },
    [spotInView],
  );

  /**
   * Open a story. `fly` goes to its spot on the map in view; without it (a pin,
   * an area, Wander) the map stays and a phone shows only the strip.
   * `findMap`: a spot on another map is gone to as well (search, which looks
   * through the whole atlas). `inSheet`: asked for inside the open story, or by a pin
   * beside it: it keeps its height. `at`: the pin pressed on the v2 canvas, of any map on screen: one stays
   * where one is, whichever map that pin is on. `through`: the pin it is reached by, whose name
   * the card has. `sameStory`: it is the open one, so no new Back entry.
   */
  const openEntity = useCallback(
    (
      id: string,
      fly = true,
      {
        findMap = false,
        inSheet = false,
        at,
        through,
        sameStory = false,
      }: {
        findMap?: boolean;
        inSheet?: boolean;
        at?: PressedPin;
        through?: PinSpot;
        sameStory?: boolean;
      } = {},
    ) => {
      const activeId = activeMapIdRef.current;
      const size: SheetSize = inSheet ? sheetSize : fly ? "half" : "peek";
      const spots = data ? spotsOf(data.project) : [];
      const elsewhere =
        findMap &&
        spots.some((p) => p.entityId === id) &&
        !spots.some((p) => p.entityId === id && p.mapId === activeId);
      // Same rule as a URL naming this map and entity with no center: stay on
      // the active map and fly to the entity's placement there, if it has one.
      // v2 on the ocean, or `elsewhere`: the entity's own map.
      const ocean = data?.tree.ocean;
      const r =
        data && !at && (activeId || ocean)
          ? resolveDeepLink(
              { mapId: elsewhere ? null : activeId, entityId: id, center: null, zoom: null },
              { maps: data.project.maps, placements: spots },
              {
                currentMapId: activeId,
                defaultMapId: activeId,
                hasDesktopAside,
                ocean: oceanOption(data.tree),
              },
            )
          : null;
      const switching = !!r && r.mapId !== activeId;
      const flyMap = data?.project.maps.find((m) => m.id === r?.mapId);
      const lift = (c: CanvasCameraState) =>
        hasDesktopAside || !data ? c : lifted(c, size, turnOf(data.tree, r?.mapId));
      const cam =
        switching && ocean && fly && r.fly ? lift(cameraAt(r.fly, arrivalZoom(flyMap))) : null;
      // Push a history entry so Back returns to the previous entity (or no-entity state)
      const vc = switching ? null : viewCenterRef.current;
      (sameStory ? replaceViewerSearch : pushViewerSearch)(
        serializeDeepLink({
          campaign: data ? campaignOf(data) : null,
          mapId: switching ? r.mapId : activeId,
          entityId: id,
          center: cam ? { x: cam.center[0], y: cam.center[1] } : vc ? { x: vc.x, y: vc.y } : null,
          zoom: cam ? cam.zoom : (vc?.zoom ?? null),
        }),
        through,
      );
      shownSearchRef.current = window.location.search;
      setNotFound(false);
      setOpenId(id);
      setOpenPin(through ?? null);
      if (document.activeElement?.closest("aside")) {
        const row = document.activeElement.closest<HTMLElement>("[data-starter]");
        if (row) openedFromRow.current = row.dataset.starter!;
        panelFocus.current = () => document.querySelector<HTMLElement>("aside h2");
      } else openedFromRow.current = null;
      pressedPin.current = at ?? null;
      // The story is opening: its small card has done its work.
      dismissPeek();
      // Only where the desktop aside isn't rendered.
      if (!hasDesktopAside) {
        setSheetSize(size);
        setMobilePanelOpen(true);
      }
      if (switching && ocean) {
        goView({ kind: "map", mapId: r.mapId! }, cam ?? "fit", false);
        return;
      }
      if (at) {
        const spot = hasDesktopAside ? null : spotInView(at);
        const clear = spot && clearOfSheet(size, spot.at, spot.vc, spot.turn);
        if (clear) setCamera(clear);
        return;
      }
      if (switching) setActiveMapId(r.mapId);
      if (!r?.fly) return;
      if (!ocean) {
        if (fly) setFlyTarget(r.fly);
      } else if (fly) {
        setCamera(lift(cameraAt(r.fly, keepZoom(viewCenterRef.current, flyMap))));
      } else if (!hasDesktopAside && viewCenterRef.current) {
        const spot = spotInView({ mapId: r.mapId!, x: r.fly.x, y: r.fly.y });
        const clear = spot && clearOfSheet("peek", spot.at, spot.vc, spot.turn);
        if (clear) setCamera(clear);
      }
    },
    [data, hasDesktopAside, goView, dismissPeek, setActiveMapId, sheetSize, spotInView],
  );
  const openFromSheet = useCallback(
    (id: string) => openEntity(id, true, { inSheet: true }),
    [openEntity],
  );

  /**
   * v2: a pin's story. One that is open keeps its height, and its own pin changes nothing; folded
   * away with the side panel, it comes back. One opened by no pin (a link, search, an area) takes
   * the pin. Only another story, or another pin of the same note, is a new Back step.
   */
  const pressPin = useCallback(
    (pin: PressedPin) => {
      const isOpen =
        openId === pin.entityId &&
        openPin?.mapId === pin.mapId &&
        openPin.x === pin.x &&
        openPin.y === pin.y;
      if (isOpen && (sheetOpen || (hasDesktopAside && asideExpanded))) dismissPeek();
      else {
        const sameStory = isOpen || (openId === pin.entityId && !openPin);
        setAsideExpanded(true);
        openEntity(pin.entityId, false, {
          at: pin,
          through: pin,
          inSheet: sheetOpen,
          sameStory,
        });
      }
    },
    [openId, openPin, sheetOpen, hasDesktopAside, asideExpanded, dismissPeek, openEntity],
  );

  const enterMap = useCallback(
    (id: string) => {
      if (isV2) goView({ kind: "map", mapId: id }, "fit", true);
      else setActiveMapId(id);
      // An open story steps aside for the map.
      setSheetSize("peek");
    },
    [isV2, goView, setActiveMapId],
  );
  // The canvas works out all pins anew when one of these is another function.
  const leads = useMemo(() => (data?.tree.ocean ? pinsToMaps(data.project) : undefined), [data]);
  const opensName = useMemo(
    () => (data && !rulerActive ? (id: string) => data.tree.byId.get(id)?.map.name : undefined),
    [data, rulerActive],
  );
  /** A pin that opens a map: one step into it, with the pin's story beside it (on a phone, its strip). */
  const pinWays = useMemo<PinWays | undefined>(
    () =>
      // Pins, like frames, take no one away while measuring.
      data && !rulerActive
        ? {
            nameOf: opensName!,
            enter: (mapId, entityId, through) => {
              goView({ kind: "map", mapId }, "fit", true, entityId, false, through ?? null);
              setOpenId(entityId);
              setOpenPin(through ?? null);
              dismissPeek();
              if (!hasDesktopAside) {
                setSheetSize("peek");
                setMobilePanelOpen(true);
              }
            },
          }
        : undefined,
    [data, rulerActive, opensName, goView, dismissPeek, hasDesktopAside],
  );
  /** v2: the pins of the whole atlas, for the canvas. */
  const canvasPins = useMemo<CanvasPins | undefined>(
    () =>
      data?.tree.ocean
        ? {
            placements: data.project.placements,
            entityById,
            leads,
            opens: opensName,
            lookOf: (id) => pinDiscoveryClass(id, visited),
            openId,
            onOpen: pressPin,
            onEnter: (mapId, entityId, pin) => pinWays?.enter(mapId, entityId, pin),
            onPeek: (pin, ev) => onPinPeek(pin.entityId, ev, pin.mapId, pin),
            onPeekLeave,
          }
        : undefined,
    [
      data,
      entityById,
      leads,
      opensName,
      pinWays,
      visited,
      openId,
      pressPin,
      onPinPeek,
      onPeekLeave,
    ],
  );
  const regionStory = useCallback(
    (region: Region, map: MapDocument) =>
      data ? (
        <InsideLists
          compact
          inside={insideOfRegion(data.project, map, region)}
          onOpenEntity={openEntity}
          onEnterMap={enterMap}
        />
      ) : null,
    [data, openEntity, enterMap],
  );
  /** v2: an area with a note, on any map in sight: its story opens and one stays where one is. */
  const openRegion = useCallback(
    (entityId: string, map: MapDocument, region: Region) => {
      const pin =
        data && spotsOf(data.project).find((p) => p.entityId === entityId && p.mapId === map.id);
      const [x, y] = centroid(region.points);
      openEntity(entityId, false, { at: pin ?? { entityId, mapId: map.id, x, y } });
    },
    [data, openEntity],
  );
  const renderMap = useCallback<RenderMap>(
    (node, at) => (
      <MapShapes
        map={node.map}
        at={at}
        entityById={entityById}
        showGrid={showGrid}
        onOpenRegion={openRegion}
        onPeek={onPinPeek}
        onPeekLeave={onPeekLeave}
        peekEnabled={pointerFine}
        rulerActive={rulerActive}
        regionStory={regionStory}
      />
    ),
    [
      entityById,
      showGrid,
      openRegion,
      onPinPeek,
      onPeekLeave,
      pointerFine,
      rulerActive,
      regionStory,
    ],
  );

  // "Discovered" = an entity panel opened by ANY means (click, search, wander,
  // deep-link, Back). openId is the single choke point for all paths.
  useEffect(() => {
    if (openId) markVisitedEntity(openId);
  }, [openId, markVisitedEntity]);

  const meter = useMemo(
    () => (data ? discoveryMeter(data.project.placements, visited) : { discovered: 0, total: 0 }),
    [data, visited],
  );

  const [wanderEmpty, setWanderEmpty] = useState(false);
  const wander = useCallback(() => {
    if (!data) return;
    const target = selectWanderTarget(data.project.placements, visited);
    if (!target) {
      setWanderEmpty(true);
      return;
    }
    setWanderEmpty(false);
    if (data.tree.ocean) {
      showPlacement(target, false);
      openEntity(target.entityId, false, { through: target });
      return;
    }
    if (target.mapId !== activeMapId) setActiveMapId(target.mapId);
    const targetMap = data.project.maps.find((m) => m.id === target.mapId);
    openEntity(target.entityId, false, { through: target });
    if (targetMap) setFlyTarget({ x: target.x, y: target.y, height: targetMap.height });
  }, [data, visited, activeMapId, openEntity, showPlacement, setActiveMapId]);

  useEffect(() => {
    if (!wanderEmpty) return;
    const t = window.setTimeout(() => setWanderEmpty(false), 4000);
    return () => window.clearTimeout(t);
  }, [wanderEmpty]);

  // Intercept wikilink clicks inside rendered HTML
  // State, not a ref: the bottom sheet mounts its content after this component's
  // effects have run, and the links in it need the listeners all the same.
  const [panelEl, setPanelEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = panelEl;
    if (!el) return;
    const handler = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest<HTMLAnchorElement>("a.atlas-wikilink");
      if (!target) return;
      // A finger can't hover, so beside the map the first tap shows the card. Over
      // the sheet the card can't be tapped, so there a link just opens.
      if (!pointerFine && hasDesktopAside) {
        e.preventDefault();
        const id = resolvePeekEntityId(target);
        if (id) {
          const open = peekCtl.tapPeek(id, target.getBoundingClientRect());
          if (open) openEntity(open);
        }
        return;
      }
      const id = target.getAttribute("data-entity-id");
      if (!id) return;
      e.preventDefault();
      if (hasDesktopAside) openEntity(id);
      else openFromSheet(id);
    };
    const over = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("a.atlas-wikilink");
      if (!a) return;
      const id = resolvePeekEntityId(a);
      if (id) peekCtl.onTriggerEnter(id, a.getBoundingClientRect(), { x: e.clientX, y: e.clientY });
    };
    const out = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest("a.atlas-wikilink")) peekCtl.onTriggerLeave();
    };
    const move = (e: MouseEvent) => {
      peekCtl.onPointerMove({ x: e.clientX, y: e.clientY });
    };
    el.addEventListener("click", handler);
    el.addEventListener("mouseover", over);
    el.addEventListener("mouseout", out);
    el.addEventListener("mousemove", move);
    return () => {
      el.removeEventListener("click", handler);
      el.removeEventListener("mouseover", over);
      el.removeEventListener("mouseout", out);
      el.removeEventListener("mousemove", move);
    };
  }, [panelEl, openEntity, openFromSheet, pointerFine, hasDesktopAside, peekCtl]);

  const whereOf = useCallback(
    (id: string) => (data ? whereIs(data.project, { id }) : null),
    [data],
  );
  const imageOf = useCallback((id: string) => entityById.get(id)?.images[0], [entityById]);
  const searchMaps = useMemo(
    () =>
      data
        ? mapEntries(
            data.project,
            (id) => !data.tree.ocean || data.tree.byId.has(id),
            pageMap?.id ?? null,
          )
        : [],
    [data, pageMap],
  );

  const searchList = useMemo(
    () =>
      searchIndex &&
      currentEntries(searchIndex, entityById, (id) => (data ? pinNamesOf(data.project, id) : [])),
    [searchIndex, entityById, data],
  );

  // Fetch the search index on first search-open, not at mount. The ref guards
  // against re-fetching on every reopen (searchOpen flips false/true a lot).
  useEffect(() => {
    if (!searchOpen || searchIndexRequestRef.current) return;
    searchIndexRequestRef.current = loadSearchIndex()
      .then((idx) => setSearchIndex(idx))
      .catch((e: Error) => {
        // Search-index failure degrades search only — the map/entity panel
        // already loaded fine and must stay up, so this must not go through
        // setError (that would replace the whole page with the error screen).
        logger.error("Failed to load search index", e);
        setSearchIndex([]);
      });
  }, [searchOpen]);

  // Closing the panel or the sheet takes its buttons away: the focus goes back to
  // the row of the list that opened it, else to the map. The sheet hands it over once it has gone (`onCloseAutoFocus`).
  const sheetReturnRef = useRef<HTMLElement | null>(null);
  const closePanel = useCallback(() => {
    if (document.activeElement?.closest("aside")) {
      const row = openedFromRow.current;
      const onMap = mapFocusTarget();
      panelFocus.current = () =>
        (row && document.querySelector<HTMLElement>(`[data-starter="${CSS.escape(row)}"]`)) ||
        onMap;
    }
    openedFromRow.current = null;
    setOpenId(null);
  }, []);

  // Cmd/Ctrl-K opens search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "Escape") {
        if (peekCtl.peek) {
          peekCtl.dismiss();
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          return;
        }
        // Desktop entity panel is a plain <aside>, not a Radix Sheet, so it
        // gets no built-in Escape-to-close. The mobile Sheet already closes
        // on Escape on its own (Radix Dialog), so only handle this here.
        if (hasDesktopAside && openId !== null) closePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [peekCtl, searchOpen, hasDesktopAside, openId, closePanel]);

  if (error || !data) {
    return (
      <AtlasLoadState
        error={error}
        loading={!data}
        backHref={__CAMPAIGN_SITE__ ? null : "/"}
        backLabel="Back to home"
        loadingLabel="Loading atlas…"
        onRetry={retryLoad}
        extraHint={
          __INCLUDE_EDITOR__ && (
            <p className="text-xs text-muted-foreground">
              Run <code className="px-1.5 py-0.5 rounded bg-muted">npm run atlas:build</code> to
              generate <code>public/atlas/atlas.json</code>.
            </p>
          )
        }
      />
    );
  }

  // Atlas loaded but no map to render — either world.yaml has zero maps or
  // every map was filtered out. Give the user useful guidance instead of an
  // indefinite loading spinner.
  if (!activeMap && !isV2) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-background text-foreground p-6 text-center">
        <div className="max-w-md space-y-3">
          <Compass className="h-10 w-10 mx-auto text-primary opacity-70" aria-hidden="true" />
          <h1 className="font-display text-2xl text-primary">Atlas has no maps yet</h1>
          <p className="text-sm text-muted-foreground">
            The atlas published, but no map is configured for this world. Add at least one map block
            to{" "}
            <code className="px-1 py-0.5 rounded bg-muted">
              content/&lt;world&gt;/_atlas/world.yaml
            </code>
            and run <code className="px-1 py-0.5 rounded bg-muted">npm run atlas:build</code> to
            regenerate.
          </p>
          {data.project.entities.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {data.project.entities.length} entities are present — they're searchable via the
              search palette even without a map.
            </p>
          )}
          <div className="flex justify-center gap-2 pt-2">
            <Button onClick={() => setSearchOpen(true)} variant="default" className="gap-2">
              <Search className="h-4 w-4" /> Search entities (Ctrl+K)
            </Button>
            <Button asChild variant="secondary">
              <Link to="/">
                <ArrowLeft className="h-4 w-4 mr-1" />
                Home
              </Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // A campaign site's home is the ocean, on this very page: show it here, as one Back
  // step. A click that opens a new tab keeps its link.
  const goHome = (e: ReactMouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    goView({ kind: "ocean" }, "fit", activeMapId !== null || openId !== null);
    setMobilePanelOpen(false);
    setOpenId(null);
  };
  /** A map picked in the search: an open story comes along only if it leads to that map. */
  const openFoundMap = (id: string) => {
    if (data && openEntity_ && !mapsToEnter(data.project, openEntity_).some((m) => m.id === id)) {
      if (isV2) goView({ kind: "map", mapId: id }, "fit", true, null);
      else setActiveMapId(id);
      setMobilePanelOpen(false);
      setOpenId(null);
    } else enterMap(id);
  };
  const closePeekOnZoom = peekCtl.peek && <ClosePeekOnZoom onClose={dismissPeek} />;
  // Closing the sheet (its X, Escape, a tap outside, a swipe) closes the entity too, so the
  // URL sync above drops `entity=` (a replace, no Back entry) and a reload doesn't reopen it
  // (R-48). "Show on map" only folds the sheet to its strip: the pin stays selected.
  const closeSheet = () => {
    sheetReturnRef.current = mapFocusTarget();
    setMobilePanelOpen(false);
    setOpenId(null);
  };
  const resizeSheet = (size: SheetSize) => {
    setSheetSize(size);
    const vc = viewCenterRef.current;
    const pressed = pressedPin.current;
    // The one that was pressed can be far off by now.
    const pin =
      pressed && pressed.entityId === openId && spotOnScreen(pressed)
        ? pressed
        : openPlacements.find((p) => p.mapId === activeMap?.id);
    if (size !== "half" || !isV2 || !vc || !pin) return;
    const spot = spotInView(pin);
    const clear = spot && clearOfSheet("half", spot.at, spot.vc, spot.turn);
    if (clear) setCamera(clear);
  };
  const hasChildFrames =
    !!chromeMap && (data.tree.byId.get(chromeMap.id)?.children.length ?? 0) > 0;
  // No room for it on a phone (ux-flows p7), on its side or not. Where an open story covers the
  // bottom of the map, what stands there would only show in pieces.
  const showMinimap = !phoneBar && !lowScreen && !sheetOpen;
  const minimapHeight = chromeMap && showMinimap ? minimapHeightFor(chromeMap) : null;
  // While measuring, a tap on a map's frame is a point, and the hint would be wrong.
  const canMeasureHere = hasScale(chromeMap?.scale);
  const noRuler = chromeMap
    ? "This map has no scale to measure by"
    : [...data.tree.byId.values()].some((n) => hasScale(n.map.scale))
      ? "The sea has no scale. Go into a map to measure"
      : "No map here has a scale to measure by";
  const showLegend = isV2 && !(rulerOn && canMeasureHere) && (!chromeMap || hasChildFrames);

  // What stands in the map of both outputs. The scale bar and the minimap are the chrome's.
  const chromePlace =
    isV2 && chromeMap && chromeMap !== activeMap
      ? placeInView(data.tree, view, chromeMap.id)
      : null;
  const mapTools = (
    <>
      {chromeMap && (
        <ScaleBarController
          scale={chromeMap.scale}
          pxPerView={chromePlace ? 1 / scaleOf(chromePlace) : 1}
          onChange={onScaleBar}
        />
      )}
      {hasSounds && (
        <SoundscapeLayer
          sounds={sounds}
          tree={data.tree}
          view={view}
          viewHeight={activeMap?.height ?? data.tree.ocean?.height ?? 0}
          turn={turnOf(data.tree, activeMapId)}
        />
      )}
      {activeMap && (
        <RulerLayer
          active={rulerActive}
          mapId={activeMap.id}
          mapHeight={activeMap.height}
          scale={activeMap.scale}
        />
      )}
      {showMinimap && chromeMap && (
        <AtlasMinimap map={chromeMap} layers={chromeMap.layers} frozen={chromeMap !== activeMap} />
      )}
    </>
  );

  return (
    <SoundSettingsProvider>
      <div className="atlas-page h-screen w-screen flex flex-col bg-background overflow-hidden">
        <a href="#atlas-main" className="skip-to-main">
          Skip to map
        </a>
        <Held still={still}>
          <header
            className={`atlas-toolbar flex items-center gap-2 px-3 md:px-4 py-2.5 border-b border-border ${isV2 ? "flex-wrap" : ""}`}
          >
            <AtlasNavMenu
              publishedAt={data.project.publishedAt}
              showCredits={showCredits}
              showTimeline={hasDatedEntries(data.project)}
              worldName={titleName}
              tools={
                phoneBar
                  ? (close) => (
                      <PhoneBarTools
                        grid={
                          chromeMap?.grid
                            ? {
                                on: showGrid ?? chromeMap.grid.enabled !== false,
                                toggle: () =>
                                  setShowGrid((v) => !(v ?? chromeMap.grid!.enabled !== false)),
                              }
                            : undefined
                        }
                        rulerActive={rulerActive}
                        onToggleRuler={canMeasureHere ? () => setRulerActive((v) => !v) : undefined}
                        noRuler={noRuler}
                        close={close}
                        legend={
                          <PinLegendList placements={placementsOnMap} entityById={entityById} />
                        }
                      />
                    )
                  : undefined
              }
            />
            {/* v1 shows the world's name here (truncated, never hidden). v2 shows
              only the compass: the campaign chip is hidden on the phone bar, so
              the campaign name is the link's accessible name and tooltip (and
              the menu drawer's title). */}
            <Link
              to={__CAMPAIGN_SITE__ ? "/atlas" : "/"}
              onClick={__CAMPAIGN_SITE__ ? goHome : undefined}
              className={`font-display text-lg text-primary hover:opacity-80 flex shrink-0 items-center gap-2 min-w-0 ${phoneBar ? "min-h-10 min-w-10 justify-center" : ""}`}
              aria-label={
                isV2
                  ? phoneBar && data.project.campaign
                    ? `${data.project.campaign.name}, home`
                    : "Home"
                  : undefined
              }
              title={phoneBar ? data.project.campaign?.name : undefined}
            >
              <Compass className="h-5 w-5 shrink-0" aria-hidden="true" />
              {/* v2: the campaign chip beside it names the campaign (not on the phone bar). */}
              {!isV2 && <span className="truncate max-w-[8.5rem] sm:max-w-none">{titleName}</span>}
            </Link>
            {isV2 && !phoneBar && data.project.campaign && (
              <CampaignChip name={data.project.campaign.name} />
            )}
            {isV2 ? (
              <div className="min-w-0 flex-1 basis-28 md:pl-3">
                <MapBreadcrumb
                  tree={data.tree}
                  view={pageView}
                  onGo={(v) => {
                    setGlide((g) => g + 1);
                    // Q-01: the Ocean crumb shows the one ocean view (the fit, as
                    // first load and Reset do); a map's crumb returns where the
                    // user left it.
                    goView(v, v.kind === "ocean" ? "fit" : "memory", true);
                  }}
                  compact={phoneBar}
                />
              </div>
            ) : (
              <div className="flex-1" />
            )}
            {!isV2 && chromeMap && data.project.maps.length > 1 && (
              <Select
                value={chromeMap.id}
                onValueChange={(id) => {
                  setActiveMapId(id);
                  setFlyTarget(null);
                }}
              >
                <SelectTrigger className="h-8 w-[180px] text-xs" aria-label="Choose map">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {data.project.maps.map((m) => (
                    <SelectItem key={m.id} value={m.id} className="text-xs">
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {!phoneBar && chromeMap?.grid && (
              <Button
                variant={(showGrid ?? chromeMap.grid.enabled !== false) ? "secondary" : "ghost"}
                size="sm"
                className="atlas-touch-target"
                onClick={() => setShowGrid((v) => !(v ?? chromeMap.grid!.enabled !== false))}
                title="Toggle grid"
                aria-label="Toggle grid overlay"
                aria-pressed={showGrid ?? chromeMap.grid.enabled !== false}
              >
                <Grid3x3 className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            {!phoneBar && (
              <Button
                variant={rulerActive ? "secondary" : "ghost"}
                size="sm"
                // Off, it still takes the pointer: its tooltip says why.
                className="atlas-touch-target disabled:pointer-events-auto disabled:hover:bg-transparent disabled:hover:text-inherit"
                onClick={() => setRulerActive((v) => !v)}
                disabled={!canMeasureHere}
                title={canMeasureHere ? "Measure distance (click two points)" : noRuler}
                aria-label="Toggle distance ruler"
                aria-pressed={rulerActive}
              >
                <Ruler className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            {!phoneBar && <CalmModeToggle />}
            <Button
              variant="secondary"
              size={phoneBar ? "icon" : "sm"}
              onClick={() => setSearchOpen(true)}
              className={phoneBar ? "shrink-0" : "atlas-touch-target gap-2"}
              aria-label="Search atlas (Ctrl+K)"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              {!phoneBar && <span className="hidden sm:inline">Search</span>}
              {!phoneBar && (
                <kbd className="hidden md:inline lg:hidden xl:inline [@media(pointer:coarse)]:hidden text-[0.625rem] px-1.5 py-0.5 rounded bg-muted border border-border">
                  {isMac ? "⌘K" : "Ctrl K"}
                </kbd>
              )}
            </Button>
            <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
              <Link to="/atlas/browse" title="Browse all entries">
                <LayoutGrid className="h-4 w-4 mr-1" aria-hidden="true" />
                Browse
              </Link>
            </Button>
            {hasDatedEntries(data.project) && (
              <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
                <Link to="/atlas/timeline" title="Timeline of dated entries">
                  <CalendarClock className="h-4 w-4 mr-1" aria-hidden="true" />
                  Timeline
                </Link>
              </Button>
            )}
            <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
              <Link to="/atlas/secrets" title="Your character's secrets">
                <KeyRound className="h-4 w-4 mr-1" aria-hidden="true" />
                <span className="sr-only xl:not-sr-only">Secrets</span>
              </Link>
            </Button>
            {showCredits && (
              <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
                <Link to="/atlas/credits" title="Image credits">
                  <Star className="h-4 w-4 mr-1" aria-hidden="true" />
                  <span className="sr-only xl:not-sr-only">Credits</span>
                </Link>
              </Button>
            )}
            {__INCLUDE_EDITOR__ && isDmToolsEnabled() && (
              <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
                <Link to="/atlas/edit" title="DM placement editor">
                  Edit pins
                </Link>
              </Button>
            )}
            {!phoneBar && <OfflineMenu />}
            <span className="hidden xl:block text-[0.6875rem] text-muted-foreground ml-2">
              Updated{" "}
              {new Date(data.project.publishedAt).toLocaleDateString(undefined, {
                dateStyle: "medium",
              })}
            </span>
          </header>
        </Held>
        <OfflineStatus />
        {notFound && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 border-b border-border bg-muted px-4 py-1.5 text-xs text-muted-foreground"
          >
            <span>{NOT_FOUND_NOTICE}</span>
            <button
              type="button"
              className="atlas-phone-target underline hover:text-foreground"
              onClick={() => setNotFound(false)}
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex-1 flex relative min-h-0">
          <main
            id="atlas-main"
            ref={mainRef}
            // isolate: everything floating on the map stacks inside it, so no
            // map overlay can rise above the toolbar, a toast or a scrim.
            className={`flex-1 relative min-h-0 isolate ${rulerActive ? "atlas-ruler" : ""}`}
            // Puts the ruler hint right under "Done measuring" (index.css, Q-03).
            data-ruler-done={phoneBar && rulerActive ? "" : undefined}
            aria-label={`Interactive map: ${pageMap?.name ?? "Ocean"}. Use arrow keys to pan, plus and minus to zoom.`}
          >
            <h1 className="sr-only">{titleName}</h1>
            {phoneBar && rulerActive && (
              <Button
                variant="secondary"
                className="atlas-ruler-done min-h-10 min-w-10 gap-2 shadow"
                onClick={() => setRulerActive(false)}
              >
                <Ruler className="h-4 w-4" aria-hidden="true" />
                Done measuring
              </Button>
            )}
            {isV2 && (
              <AtlasCanvas
                tree={data.tree}
                view={view}
                camera={camera}
                glide={glide}
                seenMaps={seenMaps}
                className={rulerActive ? "atlas-ruler" : ""}
                onCameraChange={onCanvasCamera}
                onMovedByHand={onMovedByHand}
                // A click on a frame while measuring is a measuring point.
                onEnterMap={rulerActive ? undefined : onCanvasEnterMap}
                onFrameHover={onFrameHover}
                onViewChange={onCanvasViewChange}
                // Another map would clear the points one has set.
                keepView={rulerActive}
                pins={canvasPins}
                renderMap={renderMap}
              >
                {mapTools}
                {watchSettled}
                {closePeekOnZoom}
              </AtlasCanvas>
            )}
            {showLegend && (
              <div className="atlas-canvas-legend pointer-events-none absolute z-map-control rounded border border-border bg-background/85 px-2 py-1 text-xs text-muted-foreground">
                {`${pointerFine ? "Click" : "Tap"} or zoom into a map`}
              </div>
            )}
            {!isV2 && activeMap && (
              <>
                <OceanBackground map={activeMap} />
                <MapContainer
                  crs={FlatCRS}
                  center={[activeMap.height / 2, activeMap.width / 2]}
                  zoom={-2}
                  minZoom={-6}
                  maxZoom={4}
                  zoomControl
                  keyboard
                  keyboardPanDelta={80}
                  attributionControl={false}
                  style={{
                    width: "100%",
                    height: "100%",
                    background:
                      activeMap.water?.enabled === false
                        ? (activeMap.oceanColor ?? "#18313f")
                        : "transparent",
                    cursor: rulerActive ? "crosshair" : undefined,
                  }}
                >
                  <MapController flyTo={flyTarget} />
                  <FitMapOnOpen
                    mapId={activeMap.id}
                    mapWidth={activeMap.width}
                    mapHeight={activeMap.height}
                    skip={flyTarget !== null}
                  />
                  <FitBoundsController
                    mapWidth={activeMap.width}
                    mapHeight={activeMap.height}
                    fitRef={fitMapRef}
                  />
                  <MaxBoundsController
                    mapId={activeMap.id}
                    mapWidth={activeMap.width}
                    mapHeight={activeMap.height}
                    wrapX={activeMap.wrapX}
                  />
                  <ViewSyncController
                    mapId={activeMap.id}
                    mapHeight={activeMap.height}
                    onViewChange={handleViewChange}
                  />
                  {/* Horizontal wrap: render copies at -W, 0, +W when wrapX enabled */}
                  {(activeMap.wrapX ? [-activeMap.width, 0, activeMap.width] : [0]).map((dx) => (
                    <WrappedWorld
                      key={`wrap-${dx}`}
                      dx={dx}
                      map={activeMap}
                      placements={placementsOnMap}
                      entityById={entityById}
                      showGrid={showGrid}
                      onOpenEntity={openEntity}
                      visited={visited}
                      openId={openId}
                      onPinPeek={onPinPeek}
                      onPinPeekLeave={onPeekLeave}
                      peekEnabled={pointerFine}
                      rulerActive={rulerActive}
                      regionStory={regionStory}
                      ways={pinWays}
                    />
                  ))}
                  {mapTools}
                  {closePeekOnZoom}
                </MapContainer>
              </>
            )}

            <Held still={still}>
              {chromeMap && (
                <>
                  <MapCreditOverlay
                    map={chromeMap}
                    assetCredits={worldAssetCredits}
                    credits={worldCredits}
                    clearanceBottomPx={creditOverlayBottomPx(minimapHeight)}
                  />

                  {/* Pin legend: top-right map corner, collapsed by default; on a phone in the menu */}
                  {!phoneBar && <PinLegend placements={placementsOnMap} entityById={entityById} />}
                </>
              )}

              {/* Wander button + discovery meter — bottom-left map overlay */}
              {!sheetOpen && (
                <WanderControl
                  discovered={meter.discovered}
                  total={meter.total}
                  canWander={meter.discovered < meter.total}
                  onWander={wander}
                />
              )}

              {/* Notices: one stack above the bottom row, top to bottom. */}
              <MapNoticeDock
                minimapHeight={minimapHeight}
                creditCount={chromeMap ? mapCreditCount : 0}
                scaleBar={!!chromeMap && !!scaleBar}
              >
                <ViewToggleNotice rulerActive={rulerActive} />
                <UpdateNotice />
                {!hasDesktopAside &&
                  !chromeMap &&
                  !mobilePanelOpen &&
                  visited.size === 0 &&
                  meter.total > 0 && <PhoneWelcome name={titleName} onStart={wander} />}
                {wanderEmpty && (
                  <div className="atlas-wander-note atlas-notice self-start max-w-xs rounded-lg border bg-background/95 px-3 py-2 text-xs text-muted-foreground">
                    You have been everywhere you can go for now.
                  </div>
                )}
                {hasSounds && (
                  <SoundControl inviteHere={canSoundAt(sounds, data.tree, viewOf(chromeMap))} />
                )}
              </MapNoticeDock>

              {/* Scale bar: bottom-center; above Wander on a phone (Q-03) */}
              {chromeMap && scaleBar && !sheetOpen && (
                <div
                  className="atlas-scale-bar absolute z-map-control pointer-events-none select-none"
                  role="note"
                  aria-label={`Map scale: ${scaleBar.label}`}
                >
                  <div className="rounded bg-background/90 border border-border px-2 pb-1 pt-1 shadow-sm text-center">
                    <div
                      className="mx-auto border-b border-l border-r border-foreground/60 h-1.5 mb-0.5"
                      style={{ width: `${scaleBar.barWidth}px` }}
                      aria-hidden="true"
                    />
                    <span className="text-[0.625rem] text-muted-foreground leading-none">
                      {scaleBar.label}
                    </span>
                  </div>
                </div>
              )}
            </Held>

            {/* Reset view: under the zoom buttons (Q-03; it sat on the minimap's corner) */}
            <button
              type="button"
              onClick={() => {
                if (!isV2) {
                  fitMapRef.current?.();
                  return;
                }
                setGlide((g) => g + 1);
                setCamera("fit");
              }}
              className="atlas-reset-view atlas-focus-ring absolute z-map-control rounded bg-background/90 border border-border shadow-sm flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              aria-label="Reset map view"
              title="Reset view (fit map to screen)"
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" />
            </button>
          </main>

          <Held still={still}>
            {/* Desktop side panel — only mounts at lg+. Below that, the entity
            bottom sheet handles entity viewing instead. The aside can be
            collapsed to a 28px re-expand strip via the chevron in its
            header; state is persisted in localStorage. */}
            {asideExpanded ? (
              <aside className="hidden lg:flex w-[400px] border-l border-border bg-card flex-col relative">
                <button
                  type="button"
                  onClick={() => toggleAside(false)}
                  className="absolute top-2 -left-3 z-20 h-6 w-6 rounded-full bg-card border border-border shadow-sm flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                  aria-label="Collapse side panel"
                  title="Collapse side panel"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <EntityPanel
                  ref={setPanelEl}
                  entity={openStory}
                  placements={openPlacements}
                  entityById={entityById}
                  onOpenEntity={openEntity}
                  onClose={closePanel}
                  onShowOnMap={(p) => showPlacement(p, true)}
                  onPeek={(id, rect) => peekCtl.onTriggerEnter(id, rect)}
                  onPeekLeave={peekCtl.onTriggerLeave}
                  // Desktop only: the mobile sheet opens because an entity was
                  // picked, so its empty state is never on screen.
                  emptyState={
                    <ReadingPanelWelcome
                      worldName={titleName}
                      starters={starterEntries}
                      onOpenEntity={openEntity}
                      onSearch={() => setSearchOpen(true)}
                    />
                  }
                  credits={worldCredits}
                  assetCredits={worldAssetCredits}
                  siteName={siteName}
                  inside={insideOpen}
                  ownMaps={openMaps}
                  where={openWhere}
                  maps={data.project.maps}
                  onEnterMap={enterMap}
                />
              </aside>
            ) : (
              <aside className="hidden lg:flex w-7 border-l border-border bg-card items-start justify-center pt-2">
                <button
                  type="button"
                  onClick={() => toggleAside(true)}
                  className="h-6 w-6 rounded-full bg-card border border-border shadow-sm flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                  aria-label="Expand side panel"
                  title="Expand side panel"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </aside>
            )}
          </Held>
        </div>

        {/* The story's bottom sheet, at every width below the desktop aside's
          (1024px), tablets too. The map stays free to use above it. */}
        <Held still={still}>
          {!hasDesktopAside && (
            <StorySheet
              entity={mobilePanelOpen ? openStory : null}
              where={openWhere}
              size={sheetSize}
              onSize={resizeSheet}
              onClose={closeSheet}
              keepOpen={searchOpen || !!peekCtl.peek}
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                (sheetReturnRef.current ?? mapFocusTarget())?.focus({ preventScroll: true });
                sheetReturnRef.current = null;
              }}
            >
              <EntityPanel
                ref={setPanelEl}
                entity={openStory}
                placements={openPlacements}
                entityById={entityById}
                onOpenEntity={openFromSheet}
                onClose={closeSheet}
                onShowOnMap={(p) => {
                  showPlacement(p, true);
                  setSheetSize("peek");
                }}
                onPeek={(id, rect) => peekCtl.onTriggerEnter(id, rect)}
                onPeekLeave={peekCtl.onTriggerLeave}
                credits={worldCredits}
                assetCredits={worldAssetCredits}
                siteName={siteName}
                inside={insideOpen}
                ownMaps={openMaps}
                where={openWhere}
                maps={data.project.maps}
                onEnterMap={enterMap}
              />
            </StorySheet>
          )}
        </Held>

        {/* Search palette */}
        {searchOpen &&
          (searchList ? (
            <SearchPalette
              showTimeline={hasDatedEntries(data.project)}
              query={query}
              setQuery={setQuery}
              index={searchList}
              placements={isV2 && !chromeMap ? data.project.placements : placementsOnMap}
              onMap={!!chromeMap}
              whereOf={whereOf}
              imageOf={imageOf}
              maps={searchMaps}
              onPick={(id) => {
                setSearchOpen(false);
                setQuery("");
                openEntity(id, true, { findMap: true });
              }}
              onPickMap={(id) => {
                setSearchOpen(false);
                setQuery("");
                openFoundMap(id);
              }}
              onClose={() => setSearchOpen(false)}
            />
          ) : (
            <div
              className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm flex items-start justify-center pt-[10vh] px-4"
              onClick={() => setSearchOpen(false)}
            >
              <div
                role="status"
                aria-live="polite"
                className="w-full max-w-2xl bg-card border border-border rounded-lg shadow-2xl p-6 text-sm text-muted-foreground text-center"
              >
                Loading search…
              </div>
            </div>
          ))}
        {peekCtl.peek &&
          data &&
          entityById.get(peekCtl.peek.entityId) &&
          createPortal(
            <div
              style={{
                position: "fixed",
                left: peekCtl.peek.position.left,
                top: peekCtl.peek.position.top,
                zIndex: 1000,
              }}
            >
              <HoverPeekCard
                entity={namedAsPin(
                  entityById.get(peekCtl.peek.entityId)!,
                  data.project.placements,
                  peekCtl.peek.from.pin,
                )}
                hasPlacement={spotsOf(data.project).some(
                  (p) => p.entityId === peekCtl.peek!.entityId,
                )}
                onOpen={() => {
                  const { entityId: id, from } = peekCtl.peek!;
                  peekCtl.dismiss();
                  openEntity(id, true, { through: from.pin });
                }}
                onFlyToMap={() => {
                  const { entityId: id, from } = peekCtl.peek!;
                  peekCtl.dismiss();
                  // From a pin's card to that pin, as the card has its name.
                  const pl = from.pin ?? spotsOf(data.project).find((p) => p.entityId === id);
                  if (pl && isV2) {
                    showPlacement(pl, false);
                    openEntity(id, false, { through: from.pin });
                  } else if (pl) {
                    if (pl.mapId !== activeMapId) setActiveMapId(pl.mapId);
                    const m = data.project.maps.find((mm) => mm.id === pl.mapId);
                    openEntity(id, false, { through: from.pin });
                    if (m) setFlyTarget({ x: pl.x, y: pl.y, height: m.height });
                  }
                }}
                inside={
                  peekCtl.peek.from.frame
                    ? undefined
                    : insideOf(data.project, entityById.get(peekCtl.peek.entityId)!)
                }
                onOpenEntity={(id) => {
                  peekCtl.dismiss();
                  openEntity(id);
                }}
                opens={opensOf(peekCtl.peek.entityId, peekCtl.peek.from).flatMap(
                  (id) => data.tree.byId.get(id)?.map.name ?? [],
                )}
                onMouseEnter={peekCtl.onCardEnter}
                onMouseLeave={peekCtl.onCardLeave}
              />
            </div>,
            document.body,
          )}
      </div>
    </SoundSettingsProvider>
  );
}
