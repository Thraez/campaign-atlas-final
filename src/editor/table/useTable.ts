/** The table window, as the editor keeps up with it (R-123, part 5). */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { CanvasCamera, CanvasView } from "@/atlas/canvas/AtlasCanvas";
import { tableApi, type TableApi } from "./api";
import type { DmView, TableInfo, TableMode } from "./types";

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
  /** What was picked to open it. */
  by: DmView["by"];
}

/** What the DM sees, for the table. The editor's canvas stands upright, so its screen is a plain rectangle. */
export function viewForTable(
  { view, camera, size, place, by }: Looking,
  screen: { clientWidth: number; clientHeight: number } | null,
): DmView {
  const map = view.kind === "map" ? view.mapId : null;
  if (camera === "fit" || !screen?.clientWidth || !screen.clientHeight) {
    const center: DmView["center"] = [size.width / 2, size.height / 2];
    return { map, center, span: [size.width, size.height], place, by };
  }
  const scale = 2 ** camera.zoom;
  return {
    map,
    center: [camera.center[0], camera.center[1]],
    span: [screen.clientWidth / scale, screen.clientHeight / scale],
    place,
    by,
  };
}

/** For a window that says what players get when: that their table gets it before. */
export function tableToo(info: TableInfo | null, campaign: string): string {
  if (info?.campaign !== campaign) return "";
  const holds = (info.mode === "blank" ? info.before : info.mode) === "hold";
  return ` The table window gets it sooner: ${holds ? "when you press Show now." : "by itself, some seconds from now."}`;
}

export interface TableHere {
  /** Null: no table. */
  info: TableInfo | null;
  /** The DM still has to say for which campaign. */
  asking: boolean;
  /** A change isn't saved, or the server hasn't said how the table stands since it was. */
  unsaved: boolean;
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
  unsaved,
  api = tableApi,
}: {
  looking: Looking;
  /** What the canvas fills. */
  stage: RefObject<HTMLElement>;
  /** Save what isn't saved; why it couldn't, or null. */
  save: () => Promise<string | null>;
  /** Something isn't saved, or is on its way. */
  unsaved: boolean;
  api?: TableApi;
}): TableHere {
  const [info, setInfo] = useState<TableInfo | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /** An answer that comes after a later one is old. */
  const asked = useRef(0);
  const known = useRef(0);
  const [old, setOld] = useState(unsaved);
  const isUnsaved = useRef(unsaved);
  const ask = useCallback(async (what: () => Promise<TableInfo | null>) => {
    const n = ++asked.current;
    const saved = !isUnsaved.current;
    const now = await what();
    if (n < known.current) return;
    known.current = n;
    if (saved && !isUnsaved.current) setOld(false);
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
  // A version that waits may not be the content any more: until the server was asked after the save.
  useEffect(() => {
    isUnsaved.current = unsaved;
    if (unsaved) setOld(true);
    else if (open) void ask(api.info).catch(() => {});
  }, [unsaved, open, ask, api]);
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
  const wanted = useRef<{ key: string; view: DmView } | null>(null);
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
    unsaved: unsaved || old,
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
