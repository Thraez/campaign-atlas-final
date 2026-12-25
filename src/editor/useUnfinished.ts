import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { Point } from "@/atlas/content/schema";

const CALLED = {
  drawRoute: "route",
  drawArea: "area",
  sound: "sound area",
  leaveOut: "shape",
} as const;
type Kind = keyof typeof CALLED;

/** A route or shape with points in it, on the map it is drawn on. */
export interface Unfinished<T> {
  tool: T;
  mapId: string;
}

/**
 * The points of a line being drawn are nowhere but on screen. When something
 * else takes its place, say so with the way back, and hold a reload.
 * Returns what to call when the line is finished: then nothing is lost.
 */
export function useUnfinished<T extends { kind: string }>(
  tool: T | null,
  mapId: string | null,
  goBack: (was: Unfinished<T>) => void,
): () => void {
  const last = useRef<Unfinished<T> | null>(null);
  const finished = useRef<T | null>(null);
  const back = useRef(goBack);
  useEffect(() => {
    back.current = goBack;
    const was = last.current;
    const points = tool && "points" in tool ? (tool.points as Point[]) : [];
    const drawn = tool && tool.kind in CALLED && points.length > 0;
    last.current = drawn && mapId !== null ? { tool, mapId } : null;
    if (!was || tool?.kind === was.tool.kind || finished.current === was.tool) return;
    // One point is a click to do again.
    if ((was.tool as unknown as { points: Point[] }).points.length < 2) return;
    toast(`The ${CALLED[was.tool.kind as Kind]} you were drawing isn't kept.`, {
      duration: 15000,
      action: { label: "Go back to it", onClick: () => back.current(was) },
    });
  });
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => {
      if (last.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, []);
  return () => {
    finished.current = tool;
  };
}
