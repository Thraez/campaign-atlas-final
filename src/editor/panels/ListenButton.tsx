/** Hear a sound as players do: the site's own audio engine, on the file in the world's folder. */
import { useEffect, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SoundBed } from "@/atlas/content/schema";
import { AudioEngine } from "@/atlas/sound/AudioEngine";
import { realAudioDeps } from "@/atlas/sound/realAudioDeps";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { layerPath } from "../model/tree";
import { Problem } from "./fields";

/** A whole address, which the engine takes as it is; it ends in the file's extension. */
const audioUrl = (world: string, src: string) =>
  /^https?:/i.test(src)
    ? src
    : `${window.location.origin}${PATHS.audio}?path=${encodeURIComponent(layerPath(world, src))}`;

/** Give it a `key` of the bed and volume: a change then stops the old sound. */
export function ListenButton({
  world,
  bed,
  volume,
}: {
  world: string;
  bed: SoundBed;
  /** The map's own volume. */
  volume: number;
}) {
  const engine = useRef<AudioEngine | null>(null);
  const [state, setState] = useState<"off" | "on" | "failed">("off");
  const stop = () => {
    engine.current?.dispose();
    engine.current = null;
  };
  useEffect(() => stop, []);
  const toggle = async () => {
    if (state === "on") {
      stop();
      return setState("off");
    }
    stop();
    const e = new AudioEngine(realAudioDeps);
    engine.current = e;
    setState("on");
    try {
      e.setMasterGain(volume);
      await e.unlock();
      const result = await e.crossfadeTo({
        id: "listen",
        points: [],
        bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
        bboxArea: 0,
        bed: {
          ...bed,
          src: audioUrl(world, bed.src),
          srcFallback: bed.srcFallback && audioUrl(world, bed.srcFallback),
        },
      });
      if (engine.current === e && result === "failed") setState("failed");
    } catch {
      if (engine.current === e) setState("failed");
    }
  };
  return (
    <>
      <Button variant="secondary" size="sm" className="w-full" onClick={() => void toggle()}>
        {state === "on" ? <Square /> : <Play />} {state === "on" ? "Stop" : "Listen"}
      </Button>
      {state === "failed" && <Problem>This file can't be played in this browser.</Problem>}
    </>
  );
}
