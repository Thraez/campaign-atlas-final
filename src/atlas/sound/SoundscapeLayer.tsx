import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import { fromLatLng } from "@/atlas/canvas/canvasGeometry";
import type { MapTree } from "@/atlas/ocean/mapTree";
import type { TreeView } from "@/atlas/ocean/zoomHandoff";
import { soundAt, type AtlasSounds } from "@/atlas/sound/resolveSoundscape";
import { useSoundSettings } from "@/atlas/sound/SoundSettingsProvider";
import { useCalmMode } from "@/hooks/use-reduce-motion";

const DEBOUNCE_MS = 150;
/** A file that couldn't be had is asked for again after this long, or on coming back to its place. */
const RETRY_MS = 15_000;

interface Props {
  sounds: AtlasSounds;
  tree: MapTree;
  view: TreeView;
  /** The height of the view's map, or of the ocean: Leaflet counts from the bottom. */
  viewHeight: number;
  /** How far the view lies turned on screen, in degrees. */
  turn: number;
}

/**
 * Plays what `soundAt` says, once the canvas rests. It stands over every view alike and never stops
 * the sound when the view changes: a handoff moves nothing on screen, so one hears nothing of it.
 */
export function SoundscapeLayer(props: Props) {
  const leaflet = useMap();
  const { soundEnabled, audioUnlocked, muted, engine, setAmbiencePlaying } = useSoundSettings();
  const calmMode = useCalmMode();
  // Muted or calm fetches nothing; what is here then plays when it comes back.
  const on = soundEnabled && audioUnlocked && !muted && !calmMode;

  const here = useRef(props);
  const ask = useRef<() => void>();
  /** The place whose sound was asked for last. */
  const placed = useRef<string | null>(null);

  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** The newest answer, to leave the engine alone while it stays the same. */
    let asked: string | undefined;
    /** The answer whose file couldn't be had, and when to try it again. */
    let failed: { answer: string; until: number } | undefined;
    const settle = () => {
      const { sounds, tree, view, viewHeight, turn } = here.current;
      const { x: width, y: height } = leaflet.getSize();
      const camera = {
        center: fromLatLng(viewHeight, leaflet.getCenter()),
        zoom: leaflet.getZoom(),
        turn,
      };
      const next = soundAt(sounds, tree, view, camera, { width, height }, placed.current);
      placed.current = next?.key ?? null;
      const now = JSON.stringify(next);
      if (now === asked || (now === failed?.answer && Date.now() < failed.until)) return;
      asked = now;
      failed = undefined;
      void engine.crossfadeTo(next?.bed ?? null).then((result) => {
        if (asked === now && result === "failed") {
          asked = undefined;
          failed = { answer: now, until: Date.now() + RETRY_MS };
          // The last place's music doesn't belong here.
          void engine.crossfadeTo(null);
          return setAmbiencePlaying(false);
        }
        // A bed counts while the context is suspended (muted or hidden) too;
        // SoundControl hides the label while muted.
        if (asked === now) setAmbiencePlaying(result !== "locked" && engine.hasBed);
      });
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, DEBOUNCE_MS);
    };
    ask.current = wait;
    wait();
    leaflet.on("moveend", wait);
    leaflet.on("zoomend", wait);
    return () => {
      clearTimeout(timer);
      asked = undefined;
      ask.current = undefined;
      leaflet.off("moveend", wait);
      leaflet.off("zoomend", wait);
    };
  }, [leaflet, on, engine, setAmbiencePlaying]);

  const { sounds, tree, view, viewHeight, turn } = props;
  const mapId = view.kind === "map" ? view.mapId : null;
  useEffect(() => {
    here.current = props;
  });
  useEffect(() => ask.current?.(), [sounds, tree, mapId, viewHeight, turn]);

  // Only leaving the page's map altogether stops the sound.
  useEffect(
    () => () => {
      placed.current = null;
      setAmbiencePlaying(false);
      void engine.crossfadeTo(null);
    },
    [engine, setAmbiencePlaying],
  );

  return null;
}
