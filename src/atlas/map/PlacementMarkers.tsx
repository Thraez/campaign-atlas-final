/**
 * The player map's pins: one Marker per placement, styled from its pin preset,
 * with a permanent or hover label.
 *
 * Built so a viewer change that doesn't touch a pin doesn't touch its Leaflet
 * marker: icons come from the `pinIcon` cache, each pin is a memoised
 * `PinMarker` with stable position and handlers, and which names stand on the
 * map (`labelLayout.ts`) is worked out once per placement list and zoom, shared
 * by the wrap copies. A crowded map gets its pins in groups, the most important
 * first, so a phone can answer in between (R-91).
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Marker, Tooltip, useMap } from "react-leaflet";
import type L from "leaflet";
import type { Entity, MapPlacement } from "@/atlas/content/schema";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import { resolvePinStyle, type PinOverride, type PinPreset } from "@/atlas/pins/presets";
import {
  LABEL_RISE_PX,
  placeLabels,
  type LabelSize,
  type PinLabelDecision,
} from "@/atlas/pins/labelLayout";
import { guessSize, measureLabels, placeBySize } from "@/atlas/pins/measureLabels";
import { pinDiscoveryClass } from "@/atlas/wander/pinDiscoveryClass";
import { pinIcon } from "./pinIcon";

/** Pins that open another map (`opensMapId`, R-83). Without it they are plain pins. */
export interface PinWays {
  /** The map's name; undefined when this atlas doesn't have it, and the pin stays plain. */
  nameOf: (mapId: string) => string | undefined;
  enter: (mapId: string, entityId: string) => void;
}

interface EnrichedPin {
  /** A note's pins on one map share a placement id, so the second is `id#2`. */
  key: string;
  p: MapPlacement;
  ent: Entity;
  style: PinPreset;
}

/** Pins added to the map in one go. */
const GROUP = 40;
/** What a name wears; its look is in `src/index.css`. */
const LABEL_CLASS = "atlas-pin-label";
const OPENS_CLASS = "atlas-pin-label__opens";
/** The arrow and margin under a name are 6 px of its rise; the rest is Leaflet's `offset`. */
const LABEL_OFFSET: [number, number] = [0, 6 - LABEL_RISE_PX];

const opensOf = (p: MapPlacement, ways: PinWays | undefined) =>
  p.opensMapId ? ways?.nameOf(p.opensMapId) : undefined;

interface PinModel {
  entityById: Map<string, Entity>;
  ways: PinWays | undefined;
  /** Placed pins with a known entity, highest priority first. */
  pins: EnrichedPin[];
  /** The size of each pin's name, in the order of `pins`; measured when first needed. */
  sizes?: LabelSize[];
  /** What each pin's name does, in the order of `pins`, for the last zoom and map size. */
  labels?: { key: string; list: PinLabelDecision[] };
}

// Keyed by the page's memoised placement list, so the three wrap copies (and
// every re-render) share one model until the atlas data changes.
const models = new WeakMap<MapPlacement[], PinModel>();

function pinModel(
  placements: MapPlacement[],
  entityById: Map<string, Entity>,
  ways: PinWays | undefined,
): PinModel {
  const cached = models.get(placements);
  if (cached && cached.entityById === entityById && cached.ways === ways) return cached;
  const seen = new Map<string, number>();
  const pins = placements
    .map((p) => {
      const ent = entityById.get(p.entityId);
      if (!ent) return null;
      const style = resolvePinStyle(ent.type, p.pin as PinOverride | undefined);
      const nth = (seen.get(p.id) ?? 0) + 1;
      seen.set(p.id, nth);
      return { key: nth === 1 ? p.id : `${p.id}#${nth}`, p, ent, style };
    })
    .filter((x): x is EnrichedPin => !!x)
    .sort((a, b) => b.style.priority - a.style.priority);
  const model: PinModel = { entityById, ways, pins };
  models.set(placements, model);
  return model;
}

/**
 * Which names stand on the map at this zoom (`placeLabels`). Distances are
 * measured in projected pixels at `zoom`, which match on-screen distances
 * whatever the pan or wrap copy.
 */
function labelDecisions(
  model: PinModel,
  map: L.Map,
  zoom: number,
  H: number,
  wrapWidth: number,
): PinLabelDecision[] {
  const key = `${zoom}|${H}|${wrapWidth}`;
  if (model.labels?.key === key) return model.labels.list;
  const texts = model.pins.map(({ p, ent }) => {
    const opens = opensOf(p, model.ways);
    return { text: p.label ?? ent.title, opens: opens && `Opens ${opens}` };
  });
  model.sizes ??= measureLabels(texts, LABEL_CLASS, OPENS_CLASS) ?? undefined;
  const sizes = model.sizes ?? texts.map(guessSize);
  const list = placeLabels(
    model.pins.map(({ p, style }, i) => {
      const { x, y } = map.project([H - p.y, p.x], zoom);
      return { x, y, size: sizes[i], mode: style.labelMode };
    }),
    wrapWidth && map.project([0, wrapWidth], zoom).x - map.project([0, 0], zoom).x,
  );
  model.labels = { key, list };
  return list;
}

/** How many of the pins are on the map: a group more each time the browser is free, until all are. */
function usePinsInGroups(placements: MapPlacement[], total: number): number {
  const [shown, setShown] = useState({ placements, count: GROUP });
  const count = shown.placements === placements ? shown.count : GROUP;
  useEffect(() => {
    if (count >= total) return;
    const next = setTimeout(() => setShown({ placements, count: count + GROUP }), 0);
    return () => clearTimeout(next);
  }, [placements, count, total]);
  return count;
}

const PIN = ".atlas-viewer-pin";

/**
 * A press where the areas of several pins overlap goes to the pin whose middle
 * is nearest: the area for a finger is twice the mark, so on a crowded map the
 * one on top would take presses on its neighbours' marks. A mouse has a smaller
 * area (index.css); there the pin that lights up is the one that opens.
 */
function useNearestPin(map: L.Map) {
  useEffect(() => {
    const box = map.getContainer();
    const press = (e: MouseEvent) => {
      const hit = (e.target as Element).closest?.(PIN);
      // A press by keyboard or a screen reader is meant for the pin it is on.
      if (!hit || e.detail === 0 || matchMedia("(hover: hover) and (pointer: fine)").matches) {
        return;
      }
      const far = (pin: Element) => {
        const r = pin.getBoundingClientRect();
        return Math.hypot(r.x + r.width / 2 - e.clientX, r.y + r.height / 2 - e.clientY);
      };
      const nearest = document
        .elementsFromPoint(e.clientX, e.clientY)
        .filter((el) => el.matches(PIN))
        .reduce((a, b) => (far(b) < far(a) ? b : a), hit);
      if (nearest === hit) return;
      e.stopImmediatePropagation();
      nearest.dispatchEvent(new MouseEvent("click", e));
    };
    box.addEventListener("click", press, true);
    return () => box.removeEventListener("click", press, true);
  }, [map]);
}

interface PlacementMarkersProps {
  dx: number;
  H: number;
  /** The map's width when it repeats sideways, else 0. */
  wrapWidth?: number;
  placements: MapPlacement[];
  entityById: Map<string, Entity>;
  onOpenEntity: (id: string, fly?: boolean) => void;
  visited: Set<string>;
  openId: string | null;
  onPinPeek?: (id: string, ev: MouseEvent) => void;
  onPinPeekLeave?: () => void;
  ways?: PinWays;
}

export function PlacementMarkers({
  dx,
  H,
  wrapWidth = 0,
  placements,
  entityById,
  onOpenEntity,
  visited,
  openId,
  onPinPeek,
  onPinPeekLeave,
  ways,
}: PlacementMarkersProps) {
  const map = useMap();
  useNearestPin(map);
  // Unknown until the map stands: what sets its view as it opens runs before this
  // listens, and names placed for another zoom would lie on top of each other.
  const [zoom, setZoom] = useState<number | null>(null);
  useEffect(() => {
    const h = () => setZoom(map.getZoom());
    h();
    map.on("zoomend", h);
    return () => {
      map.off("zoomend", h);
    };
  }, [map]);

  const model = pinModel(placements, entityById, ways);
  const labels = useMemo(
    () => (zoom === null ? null : labelDecisions(model, map, zoom, H, wrapWidth)),
    [model, map, zoom, H, wrapWidth],
  );
  const count = usePinsInGroups(placements, model.pins.length);
  if (!labels) return null;

  return (
    <>
      {model.pins.slice(0, count).map(({ key, p, ent, style }, i) => (
        <PinMarker
          key={`${key}-${dx}`}
          placement={p}
          entity={ent}
          style={style}
          dx={dx}
          H={H}
          labelMode={labels[i]}
          labelSize={model.sizes?.[i]}
          discoveryClass={pinDiscoveryClass(p.entityId, visited)}
          active={p.entityId === openId}
          onOpenEntity={onOpenEntity}
          onPinPeek={onPinPeek}
          onPinPeekLeave={onPinPeekLeave}
          opens={opensOf(p, ways)}
          onEnter={ways?.enter}
        />
      ))}
    </>
  );
}

interface PinMarkerProps {
  placement: MapPlacement;
  entity: Entity;
  style: PinPreset;
  dx: number;
  H: number;
  labelMode: PinLabelDecision;
  /** How big its name is; undefined leaves the measuring to Leaflet. */
  labelSize: LabelSize | undefined;
  discoveryClass: string;
  active: boolean;
  onOpenEntity: (id: string, fly?: boolean) => void;
  onPinPeek?: (id: string, ev: MouseEvent) => void;
  onPinPeekLeave?: () => void;
  /** The name of the map the pin opens, if it opens one. */
  opens: string | undefined;
  onEnter?: PinWays["enter"];
}

const PinMarker = memo(function PinMarker({
  placement: p,
  entity: ent,
  style,
  dx,
  H,
  labelMode,
  labelSize,
  discoveryClass,
  active,
  onOpenEntity,
  onPinPeek,
  onPinPeekLeave,
  opens,
  onEnter,
}: PinMarkerProps) {
  const map = useMap();
  const dim = ent.visibility === "rumor";
  const typeLabel = playerTypeLabel(ent.type);
  const what = typeLabel ? `${ent.title}, ${typeLabel}` : ent.title;
  const a11yLabel = opens ? `${what}, opens the map ${opens}` : what;
  const icon = pinIcon(style, {
    dim,
    extraClass: active ? `${discoveryClass} atlas-viewer-pin--active` : discoveryClass,
    opensMap: !!opens,
    ariaLabel: a11yLabel,
  });
  const position = useMemo<[number, number]>(() => [H - p.y, p.x + dx], [H, p.y, p.x, dx]);
  const entityId = p.entityId;
  const target = opens && onEnter ? p.opensMapId : undefined;
  const eventHandlers = useMemo<L.LeafletEventHandlerFnMap>(() => {
    const press = () => (target ? onEnter!(target, entityId) : onOpenEntity(entityId, false));
    return {
      click: press,
      // Leaflet forwards keydown on the focused icon to its marker, but only
      // a mouse click opens it; Enter and Space should too.
      keydown: (e) => {
        const ev = (e as L.LeafletKeyboardEvent).originalEvent;
        if (ev.repeat || (ev.key !== "Enter" && ev.key !== " ")) return;
        ev.preventDefault();
        // The pin goes with this view: keep the focus on the map.
        if (target) map.getContainer().focus({ preventScroll: true });
        press();
      },
      mouseover: (e) => onPinPeek?.(entityId, e.originalEvent as MouseEvent),
      mouseout: () => onPinPeekLeave?.(),
    };
  }, [map, entityId, target, onEnter, onOpenEntity, onPinPeek, onPinPeekLeave]);
  const nameRef = useCallback(
    (tooltip: L.Tooltip | null) => {
      if (tooltip && labelSize) placeBySize(tooltip, labelSize);
    },
    [labelSize],
  );
  return (
    <Marker
      position={position}
      icon={icon}
      riseOnHover
      riseOffset={250}
      title={a11yLabel}
      eventHandlers={eventHandlers}
    >
      {labelMode !== "none" && (
        // react-leaflet reads `permanent` only when it creates the tooltip, so
        // the key remounts it when the zoom flips this pin's mode. Pins whose
        // decision didn't change keep their tooltip.
        <Tooltip
          key={labelMode}
          ref={nameRef}
          permanent={labelMode === "always"}
          direction="top"
          offset={LABEL_OFFSET}
          opacity={dim ? 0.7 : 0.95}
          className={`${LABEL_CLASS} ${LABEL_CLASS}--${ent.visibility}`}
        >
          {p.label ?? ent.title}
          {opens && <span className={OPENS_CLASS}>Opens {opens}</span>}
        </Tooltip>
      )}
    </Marker>
  );
});
