/** The table window, as the editor keeps up with it (R-123, part 5). */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { CanvasCamera, CanvasView } from "@/atlas/canvas/AtlasCanvas";
import type { TableView } from "@/atlas/table/messages";
import { tableApi, type TableApi } from "./api";
import type { TableInfo, TableMode } from "./types";

const POLL_MS = 1000;
/** A camera that fits the map says where it ended soon after: that one is meant. */
const FIT_MS = 600;
const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Where the DM looks in the editor. */
export interface Looking {
  view: CanvasView;
  camera: CanvasCamera;
  /** Of the map or the ocean in view, in its own pixels. */
  size: { width: number; height: number };
  /** The note of the place that is open. */
  place: string | null;
}

/** What the DM sees, for the table. The editor's canvas stands upright, so its screen is a plain rectangle. */
export function viewForTable(
  { view, camera, size, place }: Looking,
  screen: { clientWidth: number; clientHeight: number } | null,
): TableView {
  const map = view.kind === "map" ? view.mapId : null;
  if (camera === "fit" || !screen?.clientWidth || !screen.clientHeight) {
    const center: TableView["center"] = [size.width / 2, size.height / 2];
    return { map, center, span: [size.width, size.height], place };
  }
  const scale = 2 ** camera.zoom;
  return {
    map,
    center: [camera.center[0], camera.center[1]],
    span: [screen.clientWidth / scale, screen.clientHeight / scale],
    place,
  };
}

export interface TableHere {
  /** Null: no table. */
  info: TableInfo | null;
  /** The DM still has to say for which campaign. */
  asking: boolean;
  /** Why the last thing asked of it didn't happen. */
  problem: string | null;
  /** "" asks which campaign. */
  open: (campaign: string) => void;
  ask: (asking: boolean) => void;
  mode: (mode: TableMode) => void;
  show: () => void;
  close: () => void;
}

export function useTable({
  looking,
  stage,
  save,
  api = tableApi,
}: {
  looking: Looking;
  /** What the canvas fills. */
  stage: RefObject<HTMLElement>;
  /** Save what isn't saved; why it couldn't, or null. */
  save: () => Promise<string | null>;
  api?: TableApi;
}): TableHere {
  const [info, setInfo] = useState<TableInfo | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /** An answer that comes after a later one is old. */
  const asked = useRef(0);
  const known = useRef(0);
  const ask = useCallback(async (what: () => Promise<TableInfo | null>) => {
    const n = ++asked.current;
    const now = await what();
    if (n < known.current) return;
    known.current = n;
    const next = now?.campaign ? now : null;
    // The same as before draws nothing anew.
    setInfo((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  }, []);
  const act = useCallback(
    (what: () => Promise<TableInfo | null>) =>
      ask(what).then(
        () => setProblem(null),
        (e) => setProblem(words(e)),
      ),
    [ask],
  );

  // One that was open before this page was.
  useEffect(() => void ask(api.info).catch(() => {}), [ask, api]);

  const open = info !== null;
  useEffect(() => {
    if (!open) return;
    let timer = 0;
    let gone = false;
    let lost = false;
    const next = () => {
      timer = window.setTimeout(async () => {
        try {
          await ask(api.info);
          if (lost) setProblem(null);
          lost = false;
        } catch (e) {
          lost = true;
          if (!gone) setProblem(words(e));
        }
        if (!gone) next();
      }, POLL_MS);
    };
    next();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [open, ask, api]);

  // The view: at most one on its way, and after it the latest one only.
  const wanted = useRef<{ key: string; view: TableView } | null>(null);
  const sent = useRef("");
  const sending = useRef(false);
  const send = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (wanted.current && wanted.current.key !== sent.current) {
        const { key, view: at } = wanted.current;
        await ask(() => api.view(at));
        sent.current = key;
      }
    } catch {
      // Sent again with the next move, or the server's next start.
    } finally {
      sending.current = false;
    }
  }, [ask, api]);
  const fits = looking.camera === "fit";
  const to = info && `${info.run} ${info.campaign}`;
  const at = JSON.stringify(looking);
  useEffect(() => {
    wanted.current = null;
    if (to === null) {
      sent.current = "";
      return;
    }
    const timer = setTimeout(
      () => {
        const view = viewForTable(JSON.parse(at) as Looking, stage.current);
        wanted.current = { key: `${to} ${at}`, view };
        void send();
      },
      fits ? FIT_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [to, at, fits, stage, send]);

  return {
    info,
    asking,
    problem,
    open: (campaign) => {
      setProblem(null);
      setAsking(!campaign);
      if (!campaign) return;
      void act(async () => {
        const why = await save();
        if (why) throw new Error(why);
        return api.open(campaign);
      });
    },
    ask: setAsking,
    mode: (mode) => void act(() => api.mode(mode)),
    show: () => void act(api.show),
    close: () => {
      setAsking(false);
      void act(api.close);
    },
  };
}
