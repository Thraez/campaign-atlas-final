/**
 * Fog draft state — toggle, color, and reveal authoring (polygon + circle).
 *
 * Storage stays compatible with the existing schema: reveals are
 * `Point[][]` (polygon arrays). Circles are stored as ~32-vertex polygon
 * approximations so the player runtime needs no changes. We track the
 * editing intent (kind/center/radius) only in-memory for UX.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FogOverlay, MapDocument, Point, Region, Route } from "@/atlas/content/schema";
import { fogShapeProblem, roundFogShape } from "./fogShape";
import type { UndoStackAPI } from "@/atlas/useUndoStack";

export interface FogIssue {
  severity: "blocking" | "warning";
  code: string;
  message: string;
  index?: number;
}

const DEFAULT_COLOR = "rgba(0,0,0,0.55)";
const CIRCLE_SEGMENTS = 36;

export type FogTool = "polygon" | "circle" | "fog-polygon" | "fog-circle" | null;

export interface FogDraftAPI {
  fog: FogOverlay;
  /** True if local edits diverge from canon. */
  dirty: boolean;
  /** Pending-change count (0 or 1 — fog is a single overlay). Mirrors the
   *  routes/regions `dirtyCount` so all three tabs read one uniform field. */
  dirtyCount: number;
  setEnabled: (v: boolean) => void;
  setColor: (v: string | undefined) => void;
  // Reveal authoring
  tool: FogTool;
  setTool: (t: FogTool) => void;
  draftPoints: Point[];
  addDraftPoint: (p: Point) => void;
  removeLastDraftPoint: () => void;
  cancelDraw: () => void;
  finishDraftPolygon: () => boolean;
  /** Draw a circle by anchor + radius (in map units). Adds polygon approximation. */
  finishDraftCircle: (radius: number) => boolean;
  removeReveal: (index: number) => void;
  clearReveals: () => void;
  // Conceal authoring
  setFeatherPx: (n: number) => void;
  removeConceal: (index: number) => void;
  clearConceals: () => void;
  // Convenience reveals from existing geometry
  /** Each reveal helper returns false, and adds nothing, when the shape has no area. */
  revealRegion: (r: Region) => boolean;
  revealAroundRoute: (r: Route, points: Point[], padding: number) => boolean;
  revealAroundPin: (center: Point, radius: number) => boolean;
  reset: () => void;
  /** Phase 1B B0 — full-state snapshot for the save-boundary undo entry.
   *  null = "no local override" (fog state is purely canon). */
  snapshot: () => FogOverlay | null;
  applySnapshot: (snap: FogOverlay | null) => void;
  issues: FogIssue[];
}

function circlePolygon(cx: number, cy: number, r: number, segs = CIRCLE_SEGMENTS): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    out.push([Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r)]);
  }
  return out;
}

function bboxAroundLine(points: Point[], padding: number): Point[] {
  if (!points.length) return [];
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  minX -= padding;
  minY -= padding;
  maxX += padding;
  maxY += padding;
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
}

const DEFAULT_FOG = (mapId: string): FogOverlay => ({
  mapId,
  enabled: false,
  color: DEFAULT_COLOR,
  reveals: [],
});

export function useFogDraft(map: MapDocument | undefined, undoStack?: UndoStackAPI): FogDraftAPI {
  // Named `baseFog` to mirror `baseRoutes`/`baseRegions` in the sibling draft
  // hooks — one greppable convention for "the canon value this draft overrides".
  const baseFog: FogOverlay = useMemo(
    () => map?.fog ?? (map ? DEFAULT_FOG(map.id) : DEFAULT_FOG("")),
    [map],
  );
  const [override, setOverride] = useState<FogOverlay | null>(null);
  const fog = override ?? baseFog;
  const dirty = override !== null;
  const dirtyCount = dirty ? 1 : 0;

  const [tool, setTool] = useState<FogTool>(null);
  const [draftPoints, setDraftPoints] = useState<Point[]>([]);

  const overrideRef = useRef(override);
  useEffect(() => {
    overrideRef.current = override;
  }, [override]);

  const applyOverride = useCallback((next: FogOverlay | null) => {
    overrideRef.current = next;
    setOverride(next);
  }, []);

  /**
   * Apply a partial change to the fog overlay and (optionally) record an
   * undo entry. Records the snapshot pair (prior override, next override)
   * so Cmd+Z reverts both the visible flag and any reveal change at once.
   *
   * Named `mutateDraft` to match the undo-aware mutation primitive in the
   * sibling route/region draft hooks (fog patches a single overlay rather than
   * a collection, so it takes a partial instead of a compute callback).
   */
  const mutateDraft = useCallback(
    (p: Partial<FogOverlay>) => {
      const before = overrideRef.current;
      const cur = before ?? baseFog;
      const next: FogOverlay = { ...cur, ...p };
      // No real change → no-op.
      if (before && (Object.keys(p) as (keyof FogOverlay)[]).every((k) => before[k] === next[k]))
        return;
      applyOverride(next);
      if (undoStack) {
        undoStack.push({
          undo: () => applyOverride(before),
          redo: () => applyOverride(next),
          label: "fog",
          mapId: map?.id,
        });
      }
    },
    [baseFog, applyOverride, undoStack, map?.id],
  );

  const setEnabled = useCallback((v: boolean) => mutateDraft({ enabled: v }), [mutateDraft]);
  const setColor = useCallback((v: string | undefined) => mutateDraft({ color: v }), [mutateDraft]);

  const addDraftPoint = useCallback((p: Point) => setDraftPoints((s) => [...s, p]), []);
  const removeLastDraftPoint = useCallback(() => setDraftPoints((s) => s.slice(0, -1)), []);
  const cancelDraw = useCallback(() => {
    setTool(null);
    setDraftPoints([]);
  }, []);

  // Shapes land as they will be saved (whole pixels), and one that is flat
  // after rounding is refused: the build stops on it.
  const addReveal = useCallback(
    (raw: Point[]): boolean => {
      const poly = roundFogShape(raw);
      if (fogShapeProblem(poly)) return false;
      mutateDraft({ reveals: [...fog.reveals, poly] });
      return true;
    },
    [mutateDraft, fog.reveals],
  );

  const addConceal = useCallback(
    (raw: Point[]): boolean => {
      const poly = roundFogShape(raw);
      if (fogShapeProblem(poly)) return false;
      mutateDraft({ conceals: [...(fog.conceals ?? []), poly] });
      return true;
    },
    [mutateDraft, fog.conceals],
  );

  const finishDraftPolygon = useCallback((): boolean => {
    const added = tool === "fog-polygon" ? addConceal(draftPoints) : addReveal(draftPoints);
    if (!added) return false; // the points stay, so the DM can add another
    setDraftPoints([]);
    setTool(null);
    return true;
  }, [draftPoints, tool, addReveal, addConceal]);

  const finishDraftCircle = useCallback(
    (radius: number): boolean => {
      if (draftPoints.length < 1 || radius <= 0) return false;
      const [cx, cy] = draftPoints[0];
      const circle = circlePolygon(cx, cy, radius);
      if (!(tool === "fog-circle" ? addConceal(circle) : addReveal(circle))) return false;
      setDraftPoints([]);
      setTool(null);
      return true;
    },
    [draftPoints, tool, addReveal, addConceal],
  );

  const removeReveal = useCallback(
    (index: number) => {
      mutateDraft({ reveals: fog.reveals.filter((_, i) => i !== index) });
    },
    [mutateDraft, fog.reveals],
  );

  const clearReveals = useCallback(() => mutateDraft({ reveals: [] }), [mutateDraft]);

  const setFeatherPx = useCallback((n: number) => mutateDraft({ featherPx: n }), [mutateDraft]);

  const removeConceal = useCallback(
    (index: number) => {
      mutateDraft({ conceals: (fog.conceals ?? []).filter((_, i) => i !== index) });
    },
    [mutateDraft, fog.conceals],
  );

  const clearConceals = useCallback(() => mutateDraft({ conceals: [] }), [mutateDraft]);

  const revealRegion = useCallback((r: Region): boolean => addReveal(r.points), [addReveal]);

  const revealAroundRoute = useCallback(
    (_r: Route, points: Point[], padding: number): boolean =>
      addReveal(bboxAroundLine(points, padding)),
    [addReveal],
  );

  const revealAroundPin = useCallback(
    (center: Point, radius: number): boolean =>
      addReveal(circlePolygon(center[0], center[1], radius)),
    [addReveal],
  );

  // reset() bypasses the undo stack — see comment in useRegionDraft.ts.
  const reset = useCallback(() => {
    applyOverride(null);
    cancelDraw();
  }, [applyOverride, cancelDraw]);

  const issues = useMemo<FogIssue[]>(() => {
    const out: FogIssue[] = [];
    if (map && fog.mapId !== map.id)
      out.push({
        severity: "warning",
        code: "fog-wrong-map",
        message: `Fog mapId "${fog.mapId}" doesn't match active map.`,
      });
    (fog.conceals ?? []).forEach((poly, i) => {
      const problem = fogShapeProblem(roundFogShape(poly));
      if (problem)
        out.push({
          severity: "blocking",
          code: "fog-conceal-no-area",
          message: `Fog shape #${i + 1} ${problem}`,
          index: i,
        });
    });
    fog.reveals.forEach((poly, i) => {
      const problem = fogShapeProblem(roundFogShape(poly));
      if (problem)
        out.push({
          severity: "blocking",
          code: poly.length < 3 ? "fog-reveal-too-few-points" : "fog-reveal-no-area",
          message: `Reveal #${i + 1} ${problem}`,
          index: i,
        });
      if (map) {
        const oob = poly.some(([x, y]) => x < 0 || y < 0 || x > map.width || y > map.height);
        if (oob)
          out.push({
            severity: "warning",
            code: "fog-reveal-out-of-bounds",
            message: `Reveal #${i + 1} extends outside map bounds`,
            index: i,
          });
      }
    });
    return out;
  }, [fog, map]);

  const snapshot = useCallback((): FogOverlay | null => overrideRef.current, []);
  const applySnapshot = useCallback(
    (snap: FogOverlay | null) => {
      applyOverride(snap);
    },
    [applyOverride],
  );

  return {
    fog,
    dirty,
    dirtyCount,
    setEnabled,
    setColor,
    tool,
    setTool,
    draftPoints,
    addDraftPoint,
    removeLastDraftPoint,
    cancelDraw,
    finishDraftPolygon,
    finishDraftCircle,
    removeReveal,
    clearReveals,
    setFeatherPx,
    removeConceal,
    clearConceals,
    revealRegion,
    revealAroundRoute,
    revealAroundPin,
    reset,
    snapshot,
    applySnapshot,
    issues,
  };
}

export function fogToYamlObject(f: FogOverlay): Record<string, unknown> {
  const out: Record<string, unknown> = {
    mapId: f.mapId,
    enabled: f.enabled,
    reveals: f.reveals.map(roundFogShape),
  };
  if (f.color) out.color = f.color;
  if (f.conceals?.length) out.conceals = f.conceals.map(roundFogShape);
  if (f.featherPx !== undefined) out.featherPx = Math.round(f.featherPx);
  return out;
}
