import { useEffect, useMemo, useRef } from "react";
import { useMap } from "react-leaflet";
import { CANVAS_MAX_ZOOM } from "@/atlas/canvas/OceanZoomLimit";
import { viewZoomLimits } from "@/atlas/canvas/zoomAnchor";
import type { MapDocument } from "@/atlas/content/schema";
import type { MapTree } from "@/atlas/ocean/mapTree";
import { prepareAreas, selectActiveBed, type PreparedArea } from "@/atlas/sound/resolveSoundscape";
import { readViewport, type LeafletViewLike } from "@/atlas/sound/readViewport";
import { useSoundSettings } from "@/atlas/sound/SoundSettingsProvider";

const DEBOUNCE_MS = 150;

/** Pure: read the current view and pick the active area id. Exported for tests. */
export function computeActiveId(
  prepared: PreparedArea[],
  map: LeafletViewLike,
  mapHeight: number,
  prevId: string | null,
  closest = false,
): string | null {
  const { cx, cy, view } = readViewport(map, mapHeight);
  return selectActiveBed(prepared, cx, cy, view, prevId, closest);
}

/** Leaflet's zooms are rarely whole numbers. */
const ZOOM_SLACK = 0.01;

export function SoundscapeLayer({ map: mapDoc, tree }: { map: MapDocument; tree: MapTree }) {
  const leaflet = useMap();
  const { soundEnabled, audioUnlocked, engine, setMapMasterGain, setAmbiencePlaying } =
    useSoundSettings();
  const prepared = useMemo(() => prepareAreas(mapDoc), [mapDoc]);
  const activeId = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (mapDoc.soundscape?.enabled === false) return;
    setMapMasterGain(mapDoc.soundscape?.masterGain ?? 0.6);
  }, [setMapMasterGain, mapDoc.soundscape?.enabled, mapDoc.soundscape?.masterGain]);

  useEffect(() => {
    // Before unlock there is no AudioContext and nothing can play, so don't
    // pick a bed (and don't claim one is playing) until the gesture arrives.
    if (
      !soundEnabled ||
      !audioUnlocked ||
      mapDoc.soundscape?.enabled === false ||
      prepared.length === 0
    )
      return;

    let cancelled = false;
    // The first settle of each run always reaches the engine, so the playing
    // state is reported again after the cleanup cleared it (crossfadeTo the
    // bed already playing reports it at once, and to null stops a stale bed).
    let settledOnce = false;
    const settle = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        // Not Leaflet's own limit: that has room to spare over a map inside this one.
        const view = { kind: "map", mapId: mapDoc.id } as const;
        const [, closest] = viewZoomLimits(tree, view, leaflet.getSize(), CANVAS_MAX_ZOOM);
        const next = computeActiveId(
          prepared,
          leaflet as unknown as LeafletViewLike,
          mapDoc.height,
          activeId.current,
          leaflet.getZoom() >= closest - ZOOM_SLACK,
        );
        if (settledOnce && next === activeId.current) return;
        settledOnce = true;
        activeId.current = next;
        if (next === null) setAmbiencePlaying(false);
        // Announce playback only once the bed has really started.
        void engine.crossfadeTo(prepared.find((a) => a.id === next) ?? null).then((result) => {
          // "paused" (context suspended while muted or hidden) still counts as
          // the bed being active; SoundControl hides the label while muted.
          if (!cancelled && activeId.current === next)
            setAmbiencePlaying(result === "playing" || result === "paused");
        });
      }, DEBOUNCE_MS);
    };

    settle();
    leaflet.on("moveend", settle);
    leaflet.on("zoomend", settle);
    return () => {
      cancelled = true;
      leaflet.off("moveend", settle);
      leaflet.off("zoomend", settle);
      if (timer.current) clearTimeout(timer.current);
      setAmbiencePlaying(false);
    };
  }, [
    leaflet,
    soundEnabled,
    audioUnlocked,
    prepared,
    engine,
    mapDoc.height,
    mapDoc.id,
    tree,
    mapDoc.soundscape?.enabled,
    setAmbiencePlaying,
  ]);

  // Stop sound when switching maps.
  useEffect(() => {
    return () => {
      activeId.current = null;
      setAmbiencePlaying(false);
      void engine.crossfadeTo(null);
    };
  }, [engine, mapDoc.id, setAmbiencePlaying]);

  return null;
}
