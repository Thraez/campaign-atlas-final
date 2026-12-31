/**
 * The editor (`/atlas/edit`, ADR-0005 and ADR-0006): the shared
 * canvas in the middle, tasks on the left, the inspector or the open task on
 * the right.
 *
 * EDITOR-ONLY: routed behind `__INCLUDE_EDITOR__` in `src/App.tsx`; the
 * folder is in `src/test/helpers/editorOnlyPaths.ts`.
 */
import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AtlasCanvas, type CanvasCamera, type CanvasView } from "@/atlas/canvas/AtlasCanvas";
import { boxOf, placementCorners } from "@/atlas/canvas/canvasGeometry";
import { RulerLayer } from "@/atlas/ruler/RulerLayer";
import { AtlasLoader } from "@/atlas/content/AtlasLoader";
import type { Point } from "@/atlas/content/schema";
import type { LayerV2, MapV2, PinV2 } from "@/atlas/content/schemaV2";
import { breadcrumb } from "@/atlas/ocean/mapTree";
import { editorApi, imageUrl, type EditorNote } from "./api";
import { rememberCampaign, rememberedCampaign } from "./chosenCampaign";
import { CantOpen } from "./start/CantOpen";
import { UnreadableNotes } from "./shell/UnreadableNotes";
import { ClickSea, ClickSeaPanel } from "./blend/ClickSea";
import { DrawLeaveOut, LeaveOutPanel } from "./blend/LeaveOut";
import { BlendContext, useBlend } from "./blend/useBlend";
import { leaveOut, seaClicks, showSea } from "./model/blend";
import { AlignLayer, type AlignMode } from "./canvas/AlignLayer";
import { MapItems, SOUND_COLOR, type Selection } from "./canvas/MapItems";
import { AREA_COLOR, AreaHatch } from "./canvas/Area";
import { FogBrush, FogView } from "./canvas/FogLayer";
import { GridView } from "./canvas/GridView";
import { cameraFor } from "./canvas/cameraFor";
import { MarkedShape, type Mark } from "./canvas/MarkedShape";
import { SHOW_ALL, SmallMap, ViewTools } from "./canvas/ViewTools";
import { ClickLayer, DrawPointsLayer, EmptyClickLayer } from "./canvas/ToolLayers";
import "./editor.css";
import { HistoryPanel } from "./history/HistoryPanel";
import * as cmd from "./model/commands";
import { strokeShape } from "./model/fog";
import { addLayer, newLayerId, replaceLayerImage, updateLayer } from "./model/layers";
import { stopsOf } from "./model/mapEdits";
import { noteOfMap, placesOf, setNoteSeen, type NotePlace } from "./model/noteCommands";
import { ALL_NOTES, notesOnMaps } from "./model/noteList";
import type { Rect } from "./model/rect";
import { addSound, deleteSound, newSoundId, updateSound } from "./model/sound";
import { stackingOf, stackMap } from "./model/stacking";
import { underFog } from "./model/underFog";
import { buildEditorTree, drawnLayers, layerPath } from "./model/tree";
import { campaignVerdicts, hiddenFromCount, type Verdicts } from "./model/verdicts";
import { deleteWorld, worldInUse } from "./model/world";
import { AddMapPanel } from "./panels/AddMapPanel";
import { AlignPanel } from "./panels/AlignPanel";
import { DrawAreaPanel, StillFound } from "./panels/AreaPanels";
import { CampaignsPanel } from "./panels/CampaignsPanel";
import { DrawRoutePanel } from "./panels/DrawRoutePanel";
import { FogPanel, type FogTool } from "./panels/FogPanel";
import { HiddenPartsPanel } from "./panels/HiddenParts";
import { HideNoteToo } from "./panels/HideNoteToo";
import { Inspector } from "./panels/Inspector";
import { KeysPanel, keysUnsaved } from "./panels/KeysPanel";
import { LayersPanel } from "./panels/LayersPanel";
import { MapTreePanel } from "./panels/MapTreePanel";
import { PasteNotesPanel } from "./panels/PasteNotesPanel";
import { OnMapPanel } from "./panels/OnMapPanel";
import { NewNotePanel, NotesPanel } from "./panels/NotesPanel";
import { NotePanel } from "./panels/NotePanel";
import { PicturesPanel } from "./panels/PicturesPanel";
import { PlacePinPanel } from "./panels/PlacePinPanel";
import { ShowManyDialog } from "./panels/ShowManyDialog";
import { routePoints } from "./model/routePoints";
import { usualSpeed } from "./panels/RouteFields";
import { SyncPanel } from "./panels/SyncPanel";
import { WhichMapPanel } from "./panels/WhichMapPanel";
import { PreviewScreen } from "./publish/PreviewScreen";
import { PublishScreen } from "./publish/PublishScreen";
import { selectionFor } from "./publish/selection";
import type { Target } from "./publish/types";
import type { ShowPlan } from "./model/showMany";
import {
  comesAlone,
  hiddenWords,
  planHideMap,
  planShowMap,
  whatHides,
  type MapPlan,
} from "./model/showMap";
import { ShowMapDialog } from "./panels/ShowMapDialog";
import { SoundPanel, type SoundTool } from "./panels/SoundPanels";
import { WorldPanel } from "./panels/WorldPanel";
import { HelpPanel } from "./panels/HelpPanel";
import { grewTooBig } from "./model/bigPicture";
import { clashNames } from "./model/hideToo";
import { stillFound } from "./model/stillFound";
import { StillFoundHere } from "./panels/SearchOnly";
import { TableBar } from "./table/TableBar";
import { tableToo, useTable, type Looking } from "./table/useTable";
import { useGoTo } from "./useGoTo";
import { whatChanged } from "./shell/whatChanged";
import { panelFromLink } from "./shell/panelLink";
import { NarrowScreen } from "./shell/NarrowScreen";
import { useNarrow } from "./shell/useNarrow";
import { ConfirmDelete } from "./shell/ConfirmDelete";
import { DETAILS_ID, focusDetailsIfLost, focusField } from "./shell/focusBack";
import { Finder, type FinderEntry } from "./shell/Finder";
import { NEEDS_MAP, TaskBar, TASKS, type Task } from "./shell/TaskBar";
import { MapKey } from "./shell/MapKey";
import { TopBar } from "./shell/TopBar";
import { refuse, say, saved, sayUnsaved, settled } from "./shell/say";
import { sayWithUndo, takeStep, warnNewlyShown, wentElsewhere } from "./shell/warnNewlyShown";
import { EditorStore, type EditorState } from "./store";
import type { PinPlace } from "./model/addMaps";
import { uploadMaps, type AddMapsRequest } from "./uploadMaps";
import { useMapEdits } from "./useMapEdits";
import { useUnfinished } from "./useUnfinished";
import { useNoteActions, useNoteView } from "./useNotes";
import { rememberWhere, whereLeft } from "./whereLeft";

/** The fog panel already says so of a map that isn't found. */
const unfound = (v: Verdicts, map: string) => v.why("map", map) === "unknown-state";

type Tool =
  /** `place`: a map of the place this pin marks, on the map in view. */
  | { kind: "addMap"; place?: PinPlace & { name: string } }
  /** A task for one map, picked on the ocean: it starts once a map is open. */
  | { kind: "whichMap"; task: Task }
  | { kind: "tree"; toUnplaced?: boolean }
  | { kind: "sync" }
  | { kind: "pasteNotes" }
  /** `placed`: the pin just put down here, before the next one. */
  | { kind: "placePin"; note: string | null; placed?: { mapId: string; index: number } }
  | { kind: "notes" }
  /** `world`: none picked yet, so that of the map on screen. */
  | { kind: "hiddenParts"; world?: string }
  | { kind: "newNote"; title: string; then: "edit" | "place" }
  /** `secret`: come in at that one of its secrets. */
  | { kind: "note"; path: string; secret?: { index: number } }
  | { kind: "drawRoute"; points: Point[]; fields: cmd.RouteFields }
  // Who sees it, not who doesn't: a campaign added meanwhile then doesn't.
  | { kind: "drawArea"; points: Point[]; name: string; shownTo: ReadonlySet<string> }
  | ({ kind: "fog"; points: Point[] } & FogTool)
  | ({ kind: "sound"; points: Point[] } & SoundTool)
  | { kind: "onMap" | "ruler" }
  | { kind: "campaigns" | "history" }
  | { kind: "world"; world: string; at?: "calendar" }
  | { kind: "pictures"; world: string }
  | { kind: "help" }
  /** `back`: the note to go back to. */
  | { kind: "keys"; world: string; back?: string }
  | { kind: "layers"; layerId: string | null }
  | { kind: "leaveOut"; layerId: string; points: Point[] }
  | { kind: "clickSea"; layerId: string }
  /** `fromPin`: the map was made for the pin that opens it, so back to that one. */
  | { kind: "align"; mapId: string; mode: AlignMode; matchStep: number; fromPin?: boolean };

/** Tools that stay open while the DM goes to another map. */
const STAYS: readonly Tool["kind"][] = [
  "whichMap",
  "tree",
  "onMap",
  "placePin",
  "fog",
  "campaigns",
  "history",
  "sync",
  "pasteNotes",
  "notes",
  "hiddenParts",
  "newNote",
  "note",
  "pictures",
  "help",
];

type Ready = Extract<EditorState, { status: "ready" }>;

async function hashImage(path: string): Promise<string> {
  const res = await fetch(imageUrl(path));
  if (!res.ok) throw new Error(`Error ${res.status}`);
  const sum = await crypto.subtle.digest("SHA-256", await res.arrayBuffer());
  const hex = [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256:${hex}`;
}

export default function EditorPage() {
  const [store] = useState(() => new EditorStore(editorApi, hashImage));
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [anyway, setAnyway] = useState(false);
  const narrow = useNarrow();
  const tooNarrow = narrow && !anyway;

  useEffect(() => {
    document.title = "Atlas editor";
    void store.load();
    const leave = (e: BeforeUnloadEvent) => {
      // A field reports what was typed in it when it is left.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (keysUnsaved()) e.preventDefault();
      if (!store.hasUnsaved()) return;
      void store.flush();
      e.preventDefault();
    };
    // Back from Obsidian, or from anything else that edits the files.
    const back = () => void store.refresh();
    window.addEventListener("beforeunload", leave);
    window.addEventListener("focus", back);
    return () => {
      window.removeEventListener("beforeunload", leave);
      window.removeEventListener("focus", back);
      if (store.hasUnsaved()) void store.flush();
    };
  }, [store]);

  if (state.status === "loading") return <AtlasLoader label="Opening the editor…" />;
  if (state.status === "error") {
    return <CantOpen code={state.code} message={state.message} onOpen={() => store.load()} />;
  }
  return (
    <>
      <Editor store={store} state={state} covered={tooNarrow} narrow={narrow} />
      {tooNarrow && <NarrowScreen onGoOn={() => setAnyway(true)} />}
    </>
  );
}

/** The canvas centred on a rectangle, with room around it to work in. */
function cameraOn(r: Rect, screen: HTMLElement | null): CanvasCamera {
  const w = screen?.clientWidth || 1000;
  const h = screen?.clientHeight || 700;
  const box = boxOf(
    placementCorners({ map: "", ...r, scale: 1 }, { width: r.width, height: r.height }),
  )!;
  const zoom = Math.log2(Math.min(w / (box.maxX - box.minX), h / (box.maxY - box.minY)) / 2.2);
  return { center: [r.x + r.width / 2, r.y + r.height / 2], zoom: Math.min(4, zoom) };
}

function alignRect(state: Ready, mapId: string): Rect | null {
  const map = cmd.findMap(state.set, mapId)?.map;
  if (!map) return null;
  if (map.frame) return map.frame;
  const p = state.set.atlas.onOcean.find((o) => o.map === mapId);
  return p ? { ...p, width: map.width * p.scale, height: map.height * p.scale } : null;
}

/**
 * Works out one campaign's verdicts, before the panels ask for them. Renders
 * nothing. One component each, so React can take a click between two campaigns.
 */
function Judge({ id, verdictsFor }: { id: string; verdictsFor: (id: string) => Verdicts }) {
  verdictsFor(id);
  return null;
}

function Editor({
  store,
  state,
  covered,
  narrow,
}: {
  store: EditorStore;
  state: Ready;
  /** Something lies over all of it, so its keys do nothing. */
  covered: boolean;
  /** No room for the map beside the panel, so the panel can be put away. */
  narrow: boolean;
}) {
  const { set } = state;
  const [left] = useState(() => whereLeft(set, state.notes));
  const [view, setView] = useState<CanvasView>(
    left.map === null ? { kind: "ocean" } : { kind: "map", mapId: left.map },
  );
  const [camera, setCamera] = useState<CanvasCamera>("fit");
  const [glide, setGlide] = useState(0);
  const [tool, setTool] = useState<Tool | null>(
    left.note === null ? null : { kind: "note", path: left.note },
  );
  /** Help or Earlier versions over a drawing tool, which keeps its points beneath it. */
  const [aside, setAside] = useState<"help" | "history" | null>(null);
  const [picked, setPicked] = useState<Selection | null>(null);
  const [chosen, setChosen] = useState(rememberedCampaign);
  /** The view from before Fog chose a campaign: it comes back when Fog closes. */
  const beforeFog = useRef<string | null>(null);
  const setCampaign = (id: string) => {
    beforeFog.current = null;
    setChosen(id);
    rememberCampaign(id);
  };
  const [opacity, setOpacity] = useState(0.6);
  const [asking, setAsking] = useState<Selection | null>(null);
  const [askingCampaign, setAskingCampaign] = useState<string | null>(null);
  /** Ticked pins, while the DM reads what showing them does. */
  const [showing, setShowing] = useState<{
    mapId: string;
    pins: PinV2[];
    campaign: string;
    /** Untick them, once they are shown. */
    done: () => void;
  } | null>(null);
  /** The map a pin opens, while the DM reads what showing it does. */
  const [showingMap, setShowingMap] = useState<{ mapId: string; campaign: string } | null>(null);
  /** The kind of the last new note: the next is often one more of them. */
  const [lastType, setLastType] = useState<string | undefined>();
  const [screen, setScreen] = useState<"preview" | "publish" | null>(null);
  /** Open while set: `from` had the focus before. */
  const [finding, setFinding] = useState<{ from: Element | null } | null>(null);
  const [viewing, setViewing] = useState(SHOW_ALL);
  const [mark, setMark] = useState<Mark | null>(null);
  const [noteFilter, setNoteFilter] = useState(ALL_NOTES);
  const stage = useRef<HTMLDivElement>(null);

  // Undo or Delete can take the chosen campaign away.
  const campaign = set.campaigns.has(chosen) ? chosen : "";
  /** For the fog panel only, and not remembered. */
  const setFogCampaign = (id: string) => {
    beforeFog.current ??= campaign;
    setChosen(id);
  };

  const here = view.kind === "map" ? (cmd.findMap(set, view.mapId)?.map ?? null) : null;
  // Undo can take away the map on screen, or the one being placed.
  const gone = view.kind === "map" && !here;
  useEffect(() => {
    if (!gone) return;
    setView({ kind: "ocean" });
    setCamera("fit");
    setTool(null);
    setPicked(null);
  }, [gone]);
  const onMap = view.kind === "map" ? view.mapId : null;
  const openNotePath = tool?.kind === "note" ? tool.path : null;
  useEffect(() => rememberWhere({ map: onMap, note: openNotePath }), [onMap, openNotePath]);
  useEffect(() => wentElsewhere(store), [store, onMap]);
  // A row that was pointed at goes with its panel, and never says so.
  const kind = tool?.kind;
  useEffect(() => {
    setMark(null);
    setAside(null);
    if (kind === "fog" || beforeFog.current === null) return;
    setChosen(beforeFog.current);
    beforeFog.current = null;
  }, [kind]);
  /** Only where it is narrow. What is opened or picked next shows it again. */
  const [panelAway, setPanelAway] = useState(false);
  useEffect(() => setPanelAway(false), [kind, aside, picked, openNotePath]);
  const noPanel = narrow && panelAway;
  const align = tool?.kind === "align" ? tool : null;
  const aligned = align ? cmd.findMap(set, align.mapId) : undefined;
  const rect = align && alignRect(state, align.mapId);
  // Undo can also move it to another parent, off this screen.
  const alignLost =
    !!align && (!aligned || !rect || (aligned.map.parent ?? null) !== (here?.id ?? null));
  useEffect(() => {
    if (alignLost) setTool(null);
  }, [alignLost]);

  const notes = useMemo(() => new Map(state.notes.map((n) => [n.id, n])), [state.notes]);
  // In a big atlas what a campaign sees takes a while to work out (R-68), so an
  // edit shows first and these follow it.
  const judgedSet = useDeferredValue(set);
  const judgedNotes = useDeferredValue(state.notes);
  const judged = useMemo(() => {
    const cache = new Map<string, Verdicts>();
    return (id: string) => {
      const v = cache.get(id) ?? campaignVerdicts(judgedSet, judgedNotes, id);
      cache.set(id, v);
      return v;
    };
  }, [judgedSet, judgedNotes]);
  // A campaign added just now is not in the older set yet.
  const verdictsFor = useCallback(
    (id: string) =>
      judgedSet.campaigns.has(id) ? judged(id) : campaignVerdicts(set, state.notes, id),
    [judged, judgedSet, set, state.notes],
  );
  const [warm, setWarm] = useState(false);
  useEffect(() => startTransition(() => setWarm(true)), []);
  const verdicts = campaign ? verdictsFor(campaign) : null;
  // The maps no campaign sees, by id. After the render, when each `Judge` has
  // done its part, so an edit doesn't wait for it.
  const [unseenMaps, setUnseenMaps] = useState("");
  useEffect(() => {
    if (!warm) return;
    const ids = judgedSet.atlas.campaigns;
    const unseen = cmd
      .allMaps(judgedSet)
      .filter(({ map }) => ids.length > 0 && ids.every((c) => judged(c).map(map.id) !== null));
    setUnseenMaps(unseen.map(({ map }) => map.id).join(" "));
  }, [warm, judgedSet, judged]);

  /** A fog shape half drawn for one campaign must not end up with another. */
  const chooseCampaign = (id: string, choose = setCampaign) => {
    choose(id);
    setTool((t) => (t?.kind === "fog" ? { ...t, points: [] } : t));
  };

  const campaigns = useMemo(
    () => set.atlas.campaigns.map((id) => ({ id, name: set.campaigns.get(id)?.name ?? id })),
    [set],
  );

  const viewId = here?.id ?? null;
  const omit = align && !alignLost ? align.mapId : undefined;
  // One of several pictures, being placed. A map's only one stays put.
  const placing =
    tool?.kind === "layers" && here && here.layers.length > 1
      ? here.layers.find((l) => l.id === tool.layerId)
      : undefined;
  const placingId = placing?.id;
  const leavingOut =
    tool?.kind === "leaveOut" ? here?.layers.find((l) => l.id === tool.layerId) : undefined;
  const clickingSea =
    tool?.kind === "clickSea" ? here?.layers.find((l) => l.id === tool.layerId) : undefined;
  const blend = useBlend({
    set,
    viewId,
    hidden: (id) => !!verdicts?.map(id),
    plain: leavingOut || clickingSea ? viewId : null,
  });
  const tree = useMemo(() => {
    const unseen = new Set(unseenMaps.split(" "));
    return buildEditorTree(set, imageUrl, {
      omit,
      omitLayer: viewId && placingId ? { mapId: viewId, layerId: placingId } : undefined,
      noPictures: (viewing.off.has("pictures") && viewId) || undefined,
      // The map on screen stays clear: it is being worked on.
      hidden: (id) => id !== viewId && !!verdicts?.map(id),
      unseen: (id) => id !== viewId && !verdicts && unseen.has(id),
      blend: blend.tree,
    });
  }, [set, omit, placingId, verdicts, viewId, unseenMaps, viewing.off, blend.tree]);
  const placed = useMemo(() => notesOnMaps(set, state.notes), [set, state.notes]);
  const unplaced = useMemo(
    () => state.notes.filter((n: EditorNote) => !placed.has(n.id)),
    [state.notes, placed],
  );

  const run = useCallback(
    (label: string, command: cmd.Command): boolean => {
      const before = store.getState();
      const problem = store.run(label, command);
      if (problem) refuse(problem);
      else {
        settled();
        warnNewlyShown(store, before);
      }
      return problem === null;
    },
    [store],
  );

  const mapEdits = useMapEdits(store, run, setPicked);
  /** Bring a place on the map in view to the middle of the screen. */
  const look = (points: Point[]) => {
    if (points.length === 0 || !here) return;
    setCamera((now) => cameraFor(points, here, now, stage.current));
    setGlide((g) => g + 1);
  };

  const open = useCallback((mapId: string | null) => {
    setView(mapId === null ? { kind: "ocean" } : { kind: "map", mapId });
    setCamera("fit");
    setGlide((g) => g + 1);
    setPicked(null);
    setTool((t) => {
      if (!t || !STAYS.includes(t.kind)) return null;
      if (mapId === null && (t.kind === "fog" || t.kind === "onMap")) return null;
      return t.kind === "fog" ? { ...t, points: [] } : t;
    });
  }, []);

  const { kind: saving } = state.save;
  useEffect(() => {
    if (saving === "saved") saved();
  }, [saving]);

  const step = useCallback((way: "undo" | "redo") => takeStep(store, way), [store]);
  /** After a delete, which asks nothing first: say it, with the way back. */
  const sayDeleted = useCallback(
    (what: string) => {
      // The button that did it is often gone with the thing.
      focusDetailsIfLost();
      sayWithUndo(store, what);
    },
    [store],
  );
  /** The plan is of the atlas as it was drawn: never carry it out on another. */
  const carryOut = (
    label: string,
    names: string[],
    to: string,
    plan: Pick<ShowPlan, "command"> & Partial<Pick<ShowPlan, "texts">>,
    /** Said after it, where no window said it before. */
    also = "",
  ) => {
    const now = store.getState();
    const same =
      now.status === "ready" &&
      now.set === set &&
      now.notes === state.notes &&
      now.texts === state.texts;
    if (!same) {
      refuse("The atlas changed just now, so nothing is shown. Try again.");
      return false;
    }
    const problem = store.run(label, plan.command, plan.texts);
    if (problem) {
      refuse(problem);
      return false;
    }
    settled();
    sayDeleted(`${to} gets ${names.join(", ")} the next time you publish.${also}`);
    return true;
  };
  const showMany = (plan: ShowPlan, to: string, done: () => void) => {
    const names = [...plan.shows, ...plan.along.filter((x) => x.comes)].map((x) => x.name);
    if (carryOut(`Show ${names.length} to ${to}`, names, to, plan)) done();
  };
  const isPublic = state.hosting === "public";
  const planMap = useCallback(
    (campaign: string, mapId: string) =>
      planShowMap({ set, notes: state.notes, isPublic }, campaign, mapId),
    [set, state.notes, isPublic],
  );
  const mapPlan = useMemo(() => {
    if (!showingMap || !set.campaigns.has(showingMap.campaign)) return null;
    if (!cmd.findMap(set, showingMap.mapId)) return null;
    const plan = planMap(showingMap.campaign, showingMap.mapId);
    return "why" in plan ? null : plan;
  }, [showingMap, set, planMap]);
  const showMap = (plan: MapPlan, to: string, also = "") => {
    const more = plan.along.length;
    const names = [plan.map.name, ...(more > 0 ? [`and ${more} more that came with it`] : [])];
    carryOut(`Show ${plan.map.name} to ${to}`, names, to, plan, also);
  };
  // Of the same state of the atlas as `verdictsFor`.
  const hidesMaps = (campaign: string, mapIds: readonly string[]) =>
    judgedSet.campaigns.has(campaign)
      ? whatHides(judgedSet, judgedNotes, campaign, mapIds)
      : whatHides(set, state.notes, campaign, mapIds);
  const tickMap = (campaign: string, mapId: string, on: boolean) => {
    const name = cmd.findMap(set, mapId)?.map.name ?? mapId;
    const to = set.campaigns.get(campaign)?.name ?? campaign;
    if (!on) {
      const hides = planHideMap({ set, notes: state.notes }, campaign, mapId);
      const more = hiddenWords(hides);
      if (run(`Hide ${name} from ${to}`, hides.command) && more)
        sayWithUndo(store, `${name} is hidden from ${to}. ${more}`);
      return;
    }
    const plan = planMap(campaign, mapId);
    if ("why" in plan) refuse(`${name} can't be shown yet. ${plan.why}`);
    else if (comesAlone(plan)) showMap(plan, to, tableToo(table.info, campaign));
    else setShowingMap({ mapId, campaign });
  };
  const goTo = useGoTo(stage, open, (to, at) => {
    setTool(null);
    setPicked(to);
    setCamera(at);
  });

  const noteView = useNoteView(state, set, verdictsFor);
  const showNote = useMemo(
    () => ({
      edit: (path: string) => setTool({ kind: "note", path }),
      place: (note: string) => setTool({ kind: "placePin", note }),
      keys: (world: string, back: string) => setTool({ kind: "keys", world, back }),
      go: ({ mapId, pin, area }: NotePlace) => {
        open(mapId);
        setTool(null);
        if (pin !== undefined) setPicked({ kind: "pin", mapId, index: pin });
        else if (area) setPicked({ kind: "region", mapId, regionId: area.id });
      },
      close: () => setTool(null),
      deleted: (n: EditorNote) =>
        sayDeleted(`${n.title} is deleted. Its text is in the archive folder.`),
    }),
    [open, sayDeleted],
  );
  const noteActions = useNoteActions(store, showNote);

  /** Show the map on what it sits on, with the handles. */
  const startAlign = useCallback(
    (mapId: string, fromPin = false) => {
      const now = store.getState();
      if (now.status !== "ready") return;
      const parent = cmd.findMap(now.set, mapId)?.map.parent;
      const r = alignRect(now, mapId);
      if (!r) return;
      setPicked(null);
      setView(parent === undefined ? { kind: "ocean" } : { kind: "map", mapId: parent });
      setCamera(cameraOn(r, stage.current));
      setTool({ kind: "align", mapId, mode: "drag", matchStep: 0, fromPin });
    },
    [store],
  );

  const finishAlign = (mapId: string) => {
    const opener = align?.fromPin ? (here?.pins ?? []).findIndex((p) => p.opensMap === mapId) : -1;
    setTool(null);
    setPicked(
      here && opener >= 0 ? { kind: "pin", mapId: here.id, index: opener } : { kind: "map", mapId },
    );
  };

  const setRect = (r: Rect): boolean => {
    if (!aligned) return false;
    const { map } = aligned;
    return map.parent !== undefined
      ? run(`Place ${map.name}`, cmd.setFrame(map.id, r))
      : run(
          `Place ${map.name}`,
          cmd.setPlacement({
            map: map.id,
            x: r.x,
            y: r.y,
            scale: r.width / map.width,
            rotation: r.rotation,
          }),
        );
  };

  const addMaps = async (r: AddMapsRequest): Promise<string | null> => {
    const parent = r.where.kind === "inside" ? r.where.parent : null;
    // Where the DM is looking, when that is where they go.
    const at = camera !== "fit" && viewId === parent ? camera.center : undefined;
    const done = await uploadMaps(store, r, at);
    if ("problem" in done) return done.problem;
    for (const words of done.grown) toast.warning(words, { duration: Infinity, closeButton: true });
    if (done.ids.length === 1)
      startAlign(done.ids[0], r.where.kind === "inside" && r.where.place !== undefined);
    else {
      open(parent);
      setTool(null);
      const list = parent === null ? "Maps on the ocean" : "Maps inside it";
      say(
        `Added ${done.ids.length} maps, side by side. Under "${list}", press Move beside a name to place it.`,
      );
    }
    return null;
  };

  /** Upload a picture for the map in view: a new one, or in place of `layerId`. */
  const addImage = async (file: File, layerId: string | null): Promise<string | null> => {
    const found = here && cmd.findMap(set, here.id);
    if (!found) return "That map is gone.";
    const { world, map } = found;
    let image;
    try {
      image = await store.upload(world, file);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    const id = layerId ?? newLayerId(map);
    const problem = layerId
      ? store.run("Replace a picture", replaceLayerImage(map.id, layerId, image))
      : store.run("Add a picture", addLayer(map.id, id, image));
    if (problem) await store.discard(image);
    else {
      setTool((t) => (t?.kind === "layers" ? { ...t, layerId: id } : t));
      const grown = grewTooBig(file, image.bytes);
      if (grown) toast.warning(grown, { duration: Infinity, closeButton: true });
    }
    return problem;
  };

  const doRemove = (s: Selection) => {
    const map = cmd.findMap(set, s.mapId)?.map;
    if (!map) return;
    if (s.kind === "map") {
      if (run(`Delete ${map.name}`, cmd.deleteMap(map.id))) {
        if (viewId === map.id) open(map.parent ?? null);
        sayDeleted(`${map.name} is deleted. Its notes stay.`);
      }
    } else if (s.kind === "pin") {
      const routes = cmd.routesAtPin(map, s.index).map((r) => r.name);
      const name = pinName(map, s.index);
      if (run("Delete pin", cmd.deletePin(map.id, s.index))) {
        sayDeleted(`The pin of ${name} is deleted. Its note stays.`);
        if (routes.length > 0)
          say(
            `${routes.join(", ")} stopped at this pin. The line stays, but it is DM only now: pick it to show it to players again.`,
          );
      }
    } else if (s.kind === "region") {
      const name = map.regions?.find((r) => r.id === s.regionId)?.name;
      if (run("Delete area", cmd.deleteRegion(map.id, s.regionId)))
        sayDeleted(`${name} is deleted.`);
    } else if (s.kind === "sound") {
      if (run("Delete sound", deleteSound(map.id, s.soundId))) sayDeleted("The sound is deleted.");
    } else {
      const name = map.routes?.find((r) => r.id === s.routeId)?.name;
      if (run("Delete route", cmd.deleteRoute(map.id, s.routeId)))
        sayDeleted(`${name} is deleted.`);
    }
    setPicked(null);
  };
  const remove = (s: Selection) => {
    const map = cmd.findMap(set, s.mapId)?.map;
    if (!map) return;
    const holds =
      cmd.subtree(set, map.id).size > 1 ||
      [map.pins, map.routes, map.regions, map.sound].some((l) => l?.length);
    if (s.kind === "map" && holds) setAsking(s);
    else doRemove(s);
  };

  const drawn = useUnfinished(tool, viewId, (was) => {
    const now = store.getState();
    if (now.status !== "ready" || !cmd.findMap(now.set, was.mapId)) {
      say("The map it was on is gone.");
      return;
    }
    if (viewId !== was.mapId) open(was.mapId);
    setPicked(null);
    setAside(null);
    setTool(was.tool);
  });

  /** `name`: as just typed, when Enter in its field finishes the drawing. */
  const finishRoute = (name?: string) => {
    if (tool?.kind !== "drawRoute" || !here) return;
    if (tool.points.length < 2) return;
    const id = cmd.newRouteId(set);
    const fields = name === undefined ? tool.fields : { ...tool.fields, name };
    if (run(`Add ${fields.name}`, cmd.addRoute(here.id, id, fields, tool.points))) {
      drawn();
      setTool(null);
      setPicked({ kind: "route", mapId: here.id, routeId: id });
    } else if (!fields.name.trim()) focusField("Name");
  };

  const allBut = (some: ReadonlySet<string>) =>
    new Set(set.atlas.campaigns.filter((c) => !some.has(c)));

  const finishArea = (typed?: string) => {
    if (tool?.kind !== "drawArea" || !here || tool.points.length < 3) return;
    const { points, shownTo } = tool;
    const name = typed ?? tool.name;
    const id = cmd.newRegionId(set);
    if (run(`Add ${name}`, cmd.addRegion(here.id, id, name, points, allBut(shownTo)))) {
      drawn();
      setTool(null);
      setPicked({ kind: "region", mapId: here.id, regionId: id });
    } else if (!name.trim()) focusField("Name");
  };

  const finishSound = () => {
    if (tool?.kind !== "sound" || !here || !tool.src) return;
    if (!tool.regionId && tool.points.length < 3) return;
    const id = newSoundId(set);
    if (run("Add sound", addSound(here.id, id, tool.src, tool.regionId || tool.points))) {
      drawn();
      setTool(null);
      setPicked({ kind: "sound", mapId: here.id, soundId: id });
    }
  };

  const finishLeaveOut = () => {
    if (tool?.kind !== "leaveOut" || !here || tool.points.length < 3) return;
    const { layerId, points } = tool;
    if (!run("Leave a shape out", leaveOut(here.id, layerId, points))) return;
    drawn();
    setTool({ kind: "layers", layerId });
  };

  const paint = (shape: Point[][]) => {
    if (tool?.kind !== "fog" || !here) return;
    const label = tool.how === "reveal" ? "Reveal" : "Cover";
    if (run(label, cmd.paintFog(campaign, here.id, shape, tool.how)) && tool.points.length > 0) {
      setTool({ ...tool, points: [] });
    }
  };

  /** Close the line or shape being drawn. */
  const finish = () => {
    if (tool?.kind === "drawRoute") finishRoute();
    else if (tool?.kind === "drawArea") finishArea();
    else if (tool?.kind === "sound") finishSound();
    else if (tool?.kind === "leaveOut") finishLeaveOut();
    else if (tool?.kind === "fog" && tool.points.length > 2) paint([tool.points]);
  };

  /** The task that is open, if it has a button on the task bar. */
  const under = tool?.kind === "whichMap" ? tool.task : tool?.kind;
  const task = aside === "history" ? aside : under;

  const pickTask = (t: Task) => {
    if (aside && (t === aside || t === under)) return setAside(null);
    if (t === under) return setTool(null);
    if (t === "history") return openAside(t);
    setPicked(null);
    startTask(t);
  };
  const startTask = (t: Task) => {
    if (!here && NEEDS_MAP.includes(t)) setTool({ kind: "whichMap", task: t });
    else if (t === "placePin") setTool({ kind: "placePin", note: null });
    else if (t === "drawRoute") {
      if (!here) return;
      setTool({
        kind: "drawRoute",
        points: [],
        fields: {
          name: "",
          mode: "foot",
          speed: usualSpeed("foot", here.scale.unitLabel),
        },
      });
    } else if (t === "drawArea") {
      if (!here) return;
      setTool({ kind: "drawArea", points: [], name: "", shownTo: new Set() });
    } else if (t === "sound") {
      if (here) setTool({ kind: "sound", points: [], src: "", regionId: "" });
    } else if (t === "fog") {
      if (!here) return;
      const radius = Math.max(2, Math.round(Math.max(here.width, here.height) / 24));
      setTool({ kind: "fog", points: [], how: "reveal", by: "brush", radius });
      const [only, ...more] = set.atlas.campaigns;
      if (!campaign && only && more.length === 0) setFogCampaign(only);
    } else setTool({ kind: t });
  };

  // However the DM got to the map: the list, a click, zooming in, Find.
  const waiting = here && tool?.kind === "whichMap" ? tool.task : null;
  useEffect(() => {
    if (waiting) startTask(waiting);
    // Once, on arriving. The rest is this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  // A link can ask for a panel. Read once, so it never fights what the DM does next.
  useEffect(() => {
    const link = panelFromLink(window.location.search, set);
    if (link?.kind === "task") startTask(link.task);
    else if (link) setTool(link);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Ctrl+S. Everything saves by itself; this does it now, and says so. */
  const saveNow = async (el: HTMLElement | null) => {
    // Leaving a field saves what is typed in it; then on with the typing.
    el?.blur();
    el?.focus();
    await store.flush();
    const s = store.getState();
    if (s.status !== "ready") return;
    if (s.save.kind === "saved") say("Saved.", 2500);
    else sayUnsaved();
  };

  // Keys. Through a ref, so the listener is added once and sees this render.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      // A dialog or a menu took it.
      if (e.defaultPrevented || covered) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      const typing = !!el?.closest(
        "input:not([type=range]):not([type=checkbox]), textarea, select",
      );
      // Text has an undo of its own. A list, a colour or a box nobody typed in has none.
      const writing =
        typing &&
        !el?.closest(
          "select, input[type=color], input[type=file], input[type=radio], [data-nothing-typed]",
        );
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        // Never the browser's own window to save the page.
        e.preventDefault();
        if (!e.repeat) void saveNow(el);
        return;
      }
      if (asking || askingCampaign || showing || mapPlan || finding || screen) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        // Leaving a field saves what is typed in it.
        el?.blur();
        return setFinding({ from: el });
      }
      const key = e.key.toLowerCase();
      // Under Earlier versions a drawing waits: its panel says Undo takes back what it did.
      const drawing = aside !== "history" && tool && "points" in tool ? tool : null;
      if ((e.ctrlKey || e.metaKey) && (key === "z" || key === "y") && !writing) {
        e.preventDefault();
        const redo = key === "y" || e.shiftKey;
        // The points being drawn aren't in the store yet.
        if (drawing && drawing.points.length > 0) {
          if (!redo) setTool({ ...drawing, points: drawing.points.slice(0, -1) });
        } else step(redo ? "redo" : "undo");
      } else if (e.key === "?" && !typing) {
        openAside("help");
      } else if (e.key === "Escape") {
        if (aside) setAside(null);
        else if (tool?.kind === "fog" && tool.points.length > 0) setTool({ ...tool, points: [] });
        else if (align && align.mode === "drag") finishAlign(align.mapId);
        else if (tool?.kind === "leaveOut" || tool?.kind === "clickSea")
          setTool({ kind: "layers", layerId: tool.layerId });
        else if (tool) setTool(align ? { ...align, mode: "drag" } : null);
        else setPicked(null);
      } else if (e.key === "Enter" && drawing && !typing && !el?.closest("button")) {
        finish();
      } else if (e.key === "Delete" && !typing && !tool && picked) {
        remove(picked);
      }
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const viewSize = here ?? set.atlas.ocean;
  // Tools that use clicks on the canvas keep it on this view.
  const fog =
    here && campaign && Object.hasOwn(set.campaigns.get(campaign)!.maps, here.id)
      ? set.campaigns.get(campaign)!.maps[here.id]
      : null;
  const painting = tool?.kind === "fog" && fog?.state === "fogged" ? tool : null;
  const drawingSound = tool?.kind === "sound" && tool.src && !tool.regionId ? tool : null;
  const clicking =
    !!align ||
    !!placing ||
    !!painting ||
    !!drawingSound ||
    !!leavingOut ||
    !!clickingSea ||
    tool?.kind === "ruler" ||
    tool?.kind === "drawArea" ||
    tool?.kind === "drawRoute" ||
    (tool?.kind === "placePin" && !!tool.note && !!here);
  const asked = asking && cmd.findMap(set, asking.mapId)?.map;
  const askedCampaign = campaigns.find((c) => c.id === askingCampaign);
  const askedCount = asked ? cmd.subtree(set, asked.id).size - 1 : 0;

  /** The campaigns whose players get something. */
  const namesOf = (why: (v: Verdicts) => string | null) =>
    campaigns.filter((c) => why(verdictsFor(c.id)) === null).map((c) => c.name);

  /** Whose players don't get the map on screen. The top bar asks, as below. */
  const hiddenHere = () => {
    if (!viewId || !warm) return null;
    const of = campaigns.filter((c) => !campaign || c.id === campaign);
    const without = of.flatMap((c) => {
      const why = judgedSet.campaigns.has(c.id) ? judged(c.id).map(viewId) : null;
      return why ? [{ name: c.name, why }] : [];
    });
    if (without.length === 0) return null;
    const all = !campaign && without.length === campaigns.length;
    return {
      from: all
        ? "players"
        : without.length > 2
          ? `${without.length} of ${campaigns.length} campaigns`
          : without.map((w) => w.name).join(" and "),
      why:
        without.length === 1 ? without[0].why : without.map((w) => `${w.name}: ${w.why}`).join(" "),
    };
  };

  /** Asked by the map, not here: it takes a while in a big atlas. */
  const hiddenFrom =
    warm && !campaign && campaigns.length > 0
      ? (why: (v: Verdicts) => string | null) => {
          const ids = judgedSet.atlas.campaigns;
          return hiddenFromCount(ids.filter((c) => why(judged(c)) !== null).length, ids.length);
        }
      : null;

  const openLayers = (mapId: string) => {
    if (mapId !== viewId) open(mapId);
    setPicked(null);
    setTool({ kind: "layers", layerId: null });
  };
  const openWorld = (world: string) => {
    setPicked(null);
    setTool({ kind: "world", world });
  };

  const openAside = (kind: "help" | "history") => {
    setPicked(null);
    // The points being drawn are nowhere else yet.
    if (tool && "points" in tool) setAside(kind);
    else setTool({ kind });
  };
  const closeAside = () => (aside ? setAside(null) : setTool(null));

  const openNote = (note: EditorNote) => {
    const at = placesOf(set, note.id)[0];
    if (at) return showNote.go(at);
    const told = cmd
      .allMaps(set)
      .find(({ world, map }) => noteOfMap(state.notes, map, world)?.id === note.id);
    if (!told) {
      setPicked(null);
      return showNote.edit(note.path);
    }
    open(told.map.id);
    setTool(null);
    setPicked({ kind: "map", mapId: told.map.id });
  };

  /** What Find offers. One entry each; a task of the task bar is there by itself. */
  const finderEntries = (): FinderEntry[] => [
    ...TASKS.map((t) => ({
      id: `task ${t.id}`,
      label: t.label,
      kind: "Task",
      ...("words" in t && { words: [...t.words] }),
      run: () => {
        if (task !== t.id) pickTask(t.id);
      },
    })),
    ...(here
      ? [{ id: "ruler", label: "Ruler", kind: "Task", run: () => setTool({ kind: "ruler" }) }]
      : []),
    { id: "ocean", label: "Ocean", kind: "Map", run: () => open(null) },
    ...cmd.allMaps(set).map(({ map }) => ({
      id: `map ${map.id}`,
      label: map.name,
      kind: "Map",
      run: () => open(map.id),
    })),
    ...cmd.allMaps(set).flatMap(({ map }) =>
      (map.regions ?? []).map((r) => {
        const note = r.entityId === undefined ? undefined : notes.get(r.entityId);
        return {
          id: `area ${map.id} ${r.id}`,
          label: r.name || "Area without a name",
          kind: `Area on ${map.name}`,
          words: note ? [note.title, ...note.aliases] : [],
          run: () => goTo({ kind: "region", mapId: map.id, regionId: r.id }, map, r.points),
        };
      }),
    ),
    ...cmd.allMaps(set).flatMap(({ map }) => [
      ...(map.routes ?? []).map((r) => ({
        id: `route ${map.id} ${r.id}`,
        label: r.name,
        kind: `Route on ${map.name}`,
        run: () => goTo({ kind: "route", mapId: map.id, routeId: r.id }, map, routePoints(map, r)),
      })),
      // One that goes by its note's name is found by its note.
      ...(map.pins ?? []).flatMap((p, index) =>
        p.label && p.label !== notes.get(p.note)?.title
          ? [
              {
                id: `pin ${map.id} ${index}`,
                label: p.label,
                kind: `Pin on ${map.name}`,
                run: () => goTo({ kind: "pin", mapId: map.id, index }, map, [[p.x, p.y]]),
              },
            ]
          : [],
      ),
    ]),
    ...[...set.worlds.values()].flatMap(({ world: w }) => [
      {
        id: `world ${w.id}`,
        label: `Settings of ${w.name}`,
        kind: "World",
        run: () => openWorld(w.id),
      },
      {
        id: `keys ${w.id}`,
        label: `Player keys of ${w.name}`,
        kind: "World",
        run: () => {
          setPicked(null);
          setTool({ kind: "keys", world: w.id });
        },
      },
      {
        id: `pictures ${w.id}`,
        label: `Pictures of ${w.name}`,
        kind: "World",
        run: () => {
          setPicked(null);
          setTool({ kind: "pictures", world: w.id });
        },
      },
    ]),
    { id: "help", label: "Keys and help", kind: "Help", run: () => openAside("help") },
    ...state.notes.map((n) => ({
      id: `note ${n.world}/${n.id}`,
      label: n.title,
      kind: placed.has(n.id) ? "Note on a map" : "Note",
      words: n.aliases,
      run: () => openNote(n),
    })),
    ...unplaced.map((n) => ({
      id: `place ${n.world}/${n.id}`,
      label: `Place ${n.title}`,
      kind: "On no map yet",
      words: n.aliases,
      run: () => {
        setPicked(null);
        showNote.place(n.id);
      },
    })),
    // Under its note's name, and under the words players see of it.
    ...state.notes.flatMap((n) =>
      (n.secrets ?? []).map(({ index, who, teaser }) => ({
        id: `secret ${n.path} ${index}`,
        label: who ? `Secret for ${who}` : teaser || "Secret behind a password",
        kind: `Secret in ${n.title}`,
        words: [n.title, ...n.aliases, who, teaser, "secret"],
        run: () => setTool({ kind: "note", path: n.path, secret: { index } }),
      })),
    ),
  ];

  const wide = tool?.kind === "note" || tool?.kind === "hiddenParts";
  const panel = () => {
    const over = aside ?? tool?.kind;
    if (over === "history") {
      return <HistoryPanel store={store} state={state} onClose={closeAside} />;
    }
    if (over === "help") {
      return (
        <HelpPanel
          testWorld={state.testWorld}
          onHistory={() => openAside("history")}
          onClose={closeAside}
        />
      );
    }
    if (align && aligned && rect) {
      return (
        <AlignPanel
          map={aligned.map}
          parent={here}
          rect={rect}
          stacking={stackingOf(set, align.mapId)}
          mode={align.mode}
          matchStep={align.matchStep}
          opacity={opacity}
          onMode={(mode) => setTool({ ...align, mode, matchStep: 0 })}
          onOpacity={setOpacity}
          onRect={setRect}
          onEnterZoom={(enterZoom) =>
            run("Set where it opens", cmd.updateMap(align.mapId, { enterZoom }))
          }
          onNameSide={(nameSide) => run("Move the name", cmd.updateMap(align.mapId, { nameSide }))}
          onScale={(scale) => run("Set scale", cmd.updateMap(align.mapId, { scale }))}
          onStack={(to) =>
            run(to === "front" ? "Bring to front" : "Send to back", stackMap(align.mapId, to))
          }
          onDone={() => finishAlign(align.mapId)}
        />
      );
    }
    if (tool?.kind === "addMap") {
      return (
        <AddMapPanel
          set={set}
          here={viewId}
          place={tool.place}
          isPublic={state.hosting === "public"}
          onAdd={addMaps}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "whichMap") {
      return (
        <WhichMapPanel
          title={TASKS.find((t) => t.id === tool.task)!.label}
          set={set}
          onOpen={open}
          onAddMap={() => setTool({ kind: "addMap" })}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "tree") {
      return (
        <MapTreePanel
          set={set}
          here={viewId}
          verdicts={verdicts}
          unplaced={unplaced}
          toUnplaced={tool.toUnplaced}
          onOpen={open}
          onOpenedByKey={() => {
            setTool(null);
            // Once the panel of the map is there.
            setTimeout(() => focusField("Where it sits"));
          }}
          onNest={(id, parent) => {
            if (cmd.findMap(set, id)?.map.parent === parent) return;
            if (run("Move map", cmd.nestMap(id, parent))) startAlign(id);
          }}
          onToOcean={(id) => {
            if (cmd.findMap(set, id)?.map.parent === undefined) return;
            if (run("Move map", cmd.moveToOcean(id))) startAlign(id);
          }}
          onPlaceNote={(note) => setTool({ kind: "placePin", note })}
          onWorld={openWorld}
          onNewNote={() => setTool({ kind: "newNote", title: "", then: "edit" })}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "placePin") {
      return (
        <PlacePinPanel
          set={set}
          world={(here && cmd.findMap(set, here.id)?.world) ?? null}
          onOpen={open}
          onAddMap={() => setTool({ kind: "addMap" })}
          notes={state.notes}
          mapName={here?.name ?? null}
          placed={placed}
          picked={tool.note}
          onPick={(note) => setTool({ ...tool, note })}
          onNew={(title) => setTool({ kind: "newNote", title, then: "place" })}
          done={
            tool.placed && tool.placed.mapId === viewId && here?.pins?.[tool.placed.index]
              ? { at: tool.placed.index, name: pinName(here, tool.placed.index) }
              : undefined
          }
          onSettings={() => {
            setPicked({ kind: "pin", ...tool.placed! });
            setTool(null);
          }}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "notes") {
      return (
        <NotesPanel
          view={noteView}
          onMap={placed}
          actions={noteActions}
          filter={noteFilter}
          onFilter={setNoteFilter}
          onOpen={(n) => noteActions.edit(n.path)}
          onNew={(title) => setTool({ kind: "newNote", title, then: "edit" })}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "hiddenParts") {
      const world =
        tool.world ?? (here && cmd.findMap(set, here.id)?.world) ?? set.atlas.worlds[0] ?? "";
      return (
        <HiddenPartsPanel
          view={noteView}
          world={world}
          actions={noteActions}
          onWorld={(id) => setTool({ kind: "hiddenParts", world: id })}
          onKeys={() => setTool({ kind: "keys", world })}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "newNote") {
      const { place, edit, create } = noteActions;
      return (
        <NewNotePanel
          view={noteView}
          title={tool.title}
          world={(here && cmd.findMap(set, here.id)?.world) || set.atlas.worlds[0]}
          type={lastType ?? (tool.then === "place" ? "place" : undefined)}
          submit={tool.then === "place" ? "Write it, then place it" : "Write it"}
          onCreate={(n) => {
            const made = create(n);
            if (!made) return;
            setLastType(n.type);
            (tool.then === "place" ? place : edit)(tool.then === "place" ? made.id : made.path);
          }}
          onOpen={(n) => (tool.then === "place" ? place(n.id) : edit(n.path))}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "note") {
      return (
        <NotePanel
          path={tool.path}
          secret={tool.secret}
          view={noteView}
          actions={noteActions}
          onClose={showNote.close}
        />
      );
    }
    if (tool?.kind === "drawRoute" && here) {
      return (
        <DrawRoutePanel
          map={here}
          onScale={(label, scale) => {
            const { mode, speed } = tool.fields;
            // A speed the DM typed stays; a usual one follows the unit.
            const usual = speed === undefined || speed === usualSpeed(mode, here.scale.unitLabel);
            const fields = {
              ...tool.fields,
              speed: usual ? usualSpeed(mode, scale.unitLabel) : speed,
            };
            const done = run(label, cmd.updateMap(here.id, { scale }));
            if (done) setTool({ ...tool, fields });
            return done;
          }}
          points={tool.points}
          fields={tool.fields}
          onFields={(patch) => {
            setTool({ ...tool, fields: { ...tool.fields, ...patch } });
            return true;
          }}
          onUndoPoint={() => setTool({ ...tool, points: tool.points.slice(0, -1) })}
          onFinish={() => finishRoute()}
          onNamed={finishRoute}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "drawArea" && here) {
      return (
        <DrawAreaPanel
          set={set}
          notes={notes}
          map={here}
          points={tool.points}
          name={tool.name}
          hiddenFrom={allBut(tool.shownTo)}
          verdictsFor={verdictsFor}
          onName={(name) => {
            setTool({ ...tool, name });
            return true;
          }}
          onNamed={finishArea}
          onHiddenFrom={(hiddenFrom) => setTool({ ...tool, shownTo: allBut(hiddenFrom) })}
          onUndoPoint={() => setTool({ ...tool, points: tool.points.slice(0, -1) })}
          onFinish={finish}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "fog" && here) {
      return (
        <FogPanel
          map={here}
          campaigns={campaigns}
          campaign={set.campaigns.get(campaign)}
          unseen={verdicts && !unfound(verdicts, here.id) ? verdicts.map(here.id) : null}
          tool={tool}
          points={tool.points.length}
          clashes={clashNames(verdicts?.collisions ?? [], state.notes)}
          clashHelp={
            <HideNoteToo
              set={set}
              notes={state.notes}
              campaign={campaign}
              read={(path) => store.noteText(path)}
              onHide={(note) => hideNote(note, campaign)}
            />
          }
          underFog={verdicts ? underFog(set, here, verdicts, (i, on) => pinName(on, i)) : []}
          stillFound={
            verdicts && (
              <StillFound
                notes={notes}
                ids={stillFound(set, here.id, foggedPins(here), [verdicts], foggedFurther(here))}
              />
            )
          }
          isPublic={state.hosting === "public"}
          pinName={(i) => pinName(here, i)}
          run={run}
          onMark={setMark}
          onLook={look}
          onPaint={paint}
          onCampaign={(id) => chooseCampaign(id, setFogCampaign)}
          onState={(s) => run("Change whether it is found", cmd.setMapState(campaign, here.id, s))}
          onTool={(patch) => setTool({ ...tool, points: [], ...patch })}
          onEdge={(px) => run("Set the fog's edge", cmd.setFogEdge(campaign, here.id, px))}
          onCoverAll={() =>
            run("Cover the map", cmd.paintFog(campaign, here.id, [wholeMap(here)], "cover"))
          }
          onFinish={finish}
          onNewCampaign={() => setTool({ kind: "campaigns" })}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "sound" && here) {
      return (
        <SoundPanel
          map={here}
          world={cmd.findMap(set, here.id)!.world}
          tool={tool}
          points={tool.points.length}
          seenBy={(id) => namesOf((v) => v.region(here.id, id))}
          onTool={(patch) =>
            setTool({ ...tool, ...patch, ...("regionId" in patch && { points: [] }) })
          }
          onPick={(soundId) => {
            setTool(null);
            setPicked({ kind: "sound", mapId: here.id, soundId });
          }}
          onFinish={finishSound}
          onUndoPoint={() => setTool({ ...tool, points: tool.points.slice(0, -1) })}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "onMap" && here) {
      return (
        <OnMapPanel
          key={here.id}
          set={set}
          notes={notes}
          map={here}
          world={cmd.findMap(set, here.id)!.world}
          unplaced={unplaced}
          verdictsFor={verdictsFor}
          campaign={campaign}
          picked={picked}
          onShow={(pins, to, done) => setShowing({ mapId: here.id, pins, campaign: to, done })}
          onGo={(x) => {
            setPicked(x.kind === "map" ? null : x.selection);
            look(x.points);
          }}
          onEdit={(x) => {
            setMark(null);
            if (x.kind === "map") return open(x.selection.mapId);
            setTool(null);
            setPicked(x.selection);
            look(x.points);
          }}
          onPlace={(note) => setTool({ kind: "placePin", note })}
          onMark={setMark}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "campaigns") {
      return (
        <CampaignsPanel
          set={set}
          notes={state.notes}
          online={state.pagesCampaign}
          verdictsFor={verdictsFor}
          run={run}
          onShow={setCampaign}
          onDelete={setAskingCampaign}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "sync" || tool?.kind === "pasteNotes") {
      const shared = {
        store,
        worlds: set.atlas.worlds.map((id) => ({ id, name: set.worlds.get(id)?.world.name ?? id })),
        world: (viewId !== null && cmd.findMap(set, viewId)?.world) || "",
        unplaced,
        onPlace: () => setTool({ kind: "tree", toUnplaced: true }),
        onClose: () => setTool(null),
      };
      return tool.kind === "sync" ? (
        <SyncPanel {...shared} />
      ) : (
        <PasteNotesPanel {...shared} isPublic={state.hosting === "public"} />
      );
    }
    if (tool?.kind === "layers" && here) {
      return (
        <LayersPanel
          key={here.id}
          map={here}
          seenBy={namesOf((v) => v.map(here.id))}
          isPublic={state.hosting === "public"}
          picked={tool.layerId}
          urlOf={(src) => imageUrl(layerPath(cmd.findMap(set, here.id)!.world, src))}
          run={run}
          onPick={(layerId) => setTool({ ...tool, layerId })}
          onImage={addImage}
          onDraw={(layerId) => setTool({ kind: "leaveOut", layerId, points: [] })}
          onSea={(layerId) => setTool({ kind: "clickSea", layerId })}
          onMark={setMark}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "leaveOut" && leavingOut) {
      return (
        <LeaveOutPanel
          points={tool.points}
          onUndoPoint={() => setTool({ ...tool, points: tool.points.slice(0, -1) })}
          onFinish={finish}
          onClose={() => setTool({ kind: "layers", layerId: tool.layerId })}
        />
      );
    }
    if (tool?.kind === "clickSea" && clickingSea) {
      return (
        <ClickSeaPanel
          layer={clickingSea}
          onClose={() => setTool({ kind: "layers", layerId: tool.layerId })}
        />
      );
    }
    const world = tool?.kind === "world" && set.worlds.get(tool.world);
    if (tool?.kind === "world" && world) {
      return (
        <WorldPanel
          world={world}
          run={run}
          at={tool.at}
          onKeys={() => setTool({ kind: "keys", world: world.world.id })}
          onPictures={() => setTool({ kind: "pictures", world: world.world.id })}
          inUse={worldInUse(set, state.notes, world.world.id)}
          onDelete={() => {
            const { id, name } = world.world;
            if (!run("Delete world", deleteWorld(id, state.notes))) return;
            setTool(null);
            sayDeleted(`The world ${name} is deleted. Any files in its folder stay.`);
          }}
          onClose={() => setTool(null)}
        />
      );
    }
    const pictured = tool?.kind === "pictures" && set.worlds.get(tool.world);
    if (pictured) {
      return (
        <PicturesPanel
          key={pictured.world.id}
          world={pictured}
          notes={state.notes}
          version={state.pictures}
          run={run}
          onDelete={(path) => store.deletePicture(path)}
          onOpen={(u) => (u.path ? noteActions.edit(u.path) : openLayers(u.id))}
          onClose={() => setTool(null)}
        />
      );
    }
    const keysOf = tool?.kind === "keys" && set.worlds.get(tool.world)?.world;
    if (keysOf) {
      const { back } = tool;
      return (
        <KeysPanel
          key={keysOf.id}
          world={keysOf.id}
          name={keysOf.name}
          worlds={[...set.worlds.values()].map((w) => w.world)}
          onClose={() => (back ? noteActions.edit(back) : openWorld(keysOf.id))}
        />
      );
    }
    return (
      <Inspector
        // Another thing starts at the top of its panel, not where the last one was scrolled to.
        key={JSON.stringify(picked ?? viewId)}
        here={viewId}
        set={set}
        notes={notes}
        verdictsFor={verdictsFor}
        campaign={campaign}
        selection={picked ?? (viewId ? { kind: "map", mapId: viewId } : null)}
        actions={{
          run,
          open,
          align: startAlign,
          layers: openLayers,
          world: openWorld,
          select: setPicked,
          edits: mapEdits,
          list: () => setTool({ kind: "onMap" }),
          addMap: (mapId, pin) => {
            const map = cmd.findMap(set, mapId)?.map;
            const index = map?.pins?.indexOf(pin) ?? -1;
            if (map && index >= 0)
              setTool({
                kind: "addMap",
                place: { pin, was: map.pins!, name: pinName(map, index) },
              });
          },
          planMap,
          showMap: (to, mapId) => setShowingMap({ mapId, campaign: to }),
          whatHides: hidesMaps,
          tickMap,
          show: (mapId, pin, to) =>
            setShowing({ mapId, pins: [pin], campaign: to, done: () => {} }),
          remove,
        }}
        noteView={noteView}
        noteActions={noteActions}
      />
    );
  };

  const pinName = (map: MapV2, index: number): string => {
    const p = map.pins![index];
    return p.label ?? notes.get(p.note)?.title ?? p.note;
  };

  /** The pins the chosen campaign doesn't see because of fog. */
  const foggedPins = (map: MapV2): number[] =>
    (map.pins ?? []).flatMap((_, i) => (verdicts?.why("pin", map.id, i) === "fogged" ? [i] : []));

  /** The pins on other maps that it doesn't see because of the fog on this one. */
  const foggedFurther = (map: MapV2) =>
    (set ? cmd.allMaps(set) : []).map(({ map: m }) => ({
      map: m.id,
      pins: (m.pins ?? []).flatMap((_, i) =>
        verdicts?.why("pin", m.id, i) === "ground-fogged" &&
        verdicts.over("pin", m.id, i)?.map === map.id
          ? [i]
          : [],
      ),
    }));

  /** The notes with a pin here that the chosen campaign finds only by search or a link. */
  const searchOnlyHere =
    // The fog panel says it itself, and a tool needs the map clear.
    here && verdicts && !clicking && tool?.kind !== "fog"
      ? [...new Set((here.pins ?? []).map((p) => p.note))].flatMap((id) => {
          const note = verdicts.searchOnly(id) ? notes.get(id) : undefined;
          return note ? [note] : [];
        })
      : [];
  const hideNote = (note: EditorNote, from: string) =>
    run(`Hide ${note.title}`, setNoteSeen(note, from, false));

  /** A note without a pin opens in its own panel. */
  const unpinned = (t: Target) => (t.kind === "note" ? notes.get(t.note) : undefined);
  const screenProps = {
    save: async () => {
      await store.flush();
      const s = store.getState();
      return s.status === "ready" && s.save.kind === "saved"
        ? null
        : "Your last change isn't saved. Go back to editing and sort that out first.";
    },
    canShow: (t: Target) => selectionFor(set, t) !== null || unpinned(t) !== undefined,
    onShow: (t: Target) => {
      const s = selectionFor(set, t);
      const note = s ? undefined : unpinned(t);
      if (!s && !note) return;
      setScreen(null);
      if (!s) {
        setPicked(null);
        return noteActions.edit(note!.path);
      }
      open(s.mapId);
      setTool(null);
      setPicked(s);
    },
    onBack: () => setScreen(null),
  };

  /** The place the DM has open, for the table's card, and what was picked for it. */
  const openPlace = (): Pick<Looking, "place" | "by"> => {
    const pin = picked?.kind === "pin" && picked.mapId === here?.id && here?.pins?.[picked.index];
    const area =
      picked?.kind === "region" &&
      picked.mapId === here?.id &&
      here?.regions?.find((r) => r.id === picked.regionId);
    const of: Pick<Looking, "place" | "by"> = pin
      ? { place: pin.note, by: { kind: "pin", x: pin.x, y: pin.y } }
      : area && area.entityId !== undefined
        ? { place: area.entityId, by: { kind: "area", id: area.id } }
        : { place: null, by: null };
    if (openNotePath === null) return of;
    const note = state.notes.find((n) => n.path === openNotePath)?.id ?? null;
    // Its text, opened from the pin that is still picked: that is the same place.
    return note === of.place ? of : { place: note, by: null };
  };
  const table = useTable({
    looking: { view: here ? view : { kind: "ocean" }, camera, size: viewSize, ...openPlace() },
    stage,
    save: screenProps.save,
    unsaved: state.save.kind !== "saved",
  });

  return (
    <div className="atlas-editor flex h-screen flex-col overflow-hidden [color-scheme:dark]">
      <AreaHatch />
      {warm && judgedSet.atlas.campaigns.map((c) => <Judge key={c} id={c} verdictsFor={judged} />)}
      <TopBar
        crumbs={breadcrumbOf(tree, viewId)}
        hiddenHere={hiddenHere}
        testWorld={state.testWorld}
        campaigns={campaigns}
        campaign={campaign}
        save={state.save}
        changedElsewhere={
          state.save.kind === "conflict" ? whatChanged(state.save.paths, set, state.notes) : ""
        }
        undo={state.undo}
        redo={state.redo}
        onOpen={open}
        onFind={() => setFinding({ from: document.activeElement })}
        onCampaign={chooseCampaign}
        onUndo={() => step("undo")}
        onRedo={() => step("redo")}
        onRetry={() => void store.flush()}
        onReload={() =>
          void store.reload().then(({ problem, kept }) => {
            if (problem) {
              refuse(`Your changes couldn't be kept, so nothing was read. ${problem}`);
              return;
            }
            settled();
            if (kept) say("What you hadn't saved is under Earlier versions.");
          })
        }
        onKeepMine={() =>
          void store.keepMine().then((problem) => {
            if (problem) refuse(problem);
          })
        }
        onHistory={() => openAside("history")}
        onHelp={() => openAside("help")}
        onPreview={() => setScreen("preview")}
        onPublish={() => setScreen("publish")}
        onTable={() => table.open(table.info?.campaign ?? campaign)}
      />
      <TableBar
        table={table}
        campaigns={campaigns}
        nameOf={({ kind, id }) =>
          id === null
            ? "the ocean"
            : ((kind === "map" ? cmd.findMap(set, id)?.map.name : notes.get(id)?.title) ??
              "this place")
        }
        canShow={screenProps.canShow}
        onShow={screenProps.onShow}
      />
      <UnreadableNotes notes={state.notes} onOpen={(path) => setTool({ kind: "note", path })} />
      {screen === "preview" && (
        <PreviewScreen
          campaigns={campaigns}
          campaign={campaign}
          map={here && { id: here.id, name: here.name }}
          getsMap={(c) => !!here && verdictsFor(c).map(here.id) === null}
          {...screenProps}
        />
      )}
      {screen === "publish" && (
        <PublishScreen
          {...screenProps}
          hosting={state.hosting}
          campaigns={campaigns}
          online={state.pagesCampaign}
          onHideNote={(id, from) => {
            const note = notes.get(id);
            return !!note && hideNote(note, from);
          }}
          onRemoveVault={(paths) => store.removeVaultNotes(paths)}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <TaskBar
          active={
            task === "note" || task === "newNote"
              ? "notes"
              : (TASKS.find((t) => t.id === task)?.id ?? null)
          }
          onPick={pickTask}
        />
        <main
          ref={stage}
          className={`${tool?.kind === "ruler" ? "atlas-ruler " : ""}relative isolate min-w-0 flex-1 overflow-hidden`}
        >
          <AtlasCanvas
            tree={tree}
            view={here ? view : { kind: "ocean" }}
            camera={camera}
            onCameraChange={setCamera}
            glide={glide}
            upright
            // A new map may be meant for far out.
            roam
            onEnterMap={clicking ? undefined : open}
            onViewChange={
              clicking
                ? undefined
                : (v, c) => {
                    setView(v);
                    setCamera(c);
                    setPicked(null);
                  }
            }
          >
            {here && <GridView map={here} />}
            {here && fog?.state === "fogged" && (
              <FogView
                key={here.id}
                size={here}
                fog={fog}
                // Lighter to work in: the DM has to see what is under it.
                opacity={tool?.kind === "fog" ? 0.6 : 0.75}
              />
            )}
            {here && (
              <MapItems
                map={here}
                notes={notes}
                campaigns={set.atlas.campaigns}
                verdicts={verdicts}
                hiddenFrom={hiddenFrom}
                selection={picked}
                still={clicking}
                sounds={tool?.kind === "sound"}
                onSelect={(s) => {
                  setTool(null);
                  setPicked(s);
                }}
                onMovePin={(i, p) => run("Move pin", cmd.movePin(here.id, i, p))}
                onReshape={(id, points) =>
                  run("Reshape area", cmd.updateRegion(here.id, id, { points }))
                }
                onReshapeSound={(id, points) =>
                  run("Reshape sound", updateSound(here.id, id, { points }))
                }
                off={viewing.off}
                routeEdits={mapEdits.route(here.id)}
              />
            )}
            {here && mark && ["onMap", "fog", "layers"].includes(tool?.kind ?? "") && (
              <MarkedShape height={here.height} mark={mark} />
            )}
            {here && (
              <RulerLayer
                active={tool?.kind === "ruler"}
                mapId={here.id}
                mapHeight={here.height}
                scale={here.scale}
              />
            )}
            {here && viewing.smallMap && tree.byId.has(here.id) && (
              <SmallMap
                map={tree.byId.get(here.id)!.map}
                layers={blend.tree.layers(
                  here.id,
                  drawnLayers(cmd.findMap(set, here.id)!.world, here, imageUrl),
                )}
                stage={stage}
              />
            )}
            {!clicking && <EmptyClickLayer onClick={() => setPicked(null)} />}
            {tool?.kind === "placePin" && tool.note && here && (
              <ClickLayer
                key={tool.note}
                size={here}
                onPick={(p) => {
                  const index = here.pins?.length ?? 0;
                  if (!run("Place pin", cmd.addPin(here.id, tool.note!, p))) return;
                  // Ready for the next one. Closed, it leaves this pin's settings open.
                  const placed = { mapId: here.id, index };
                  setTool({ kind: "placePin", note: null, placed });
                  setPicked({ kind: "pin", ...placed });
                }}
              />
            )}
            {tool?.kind === "drawRoute" && here && (
              <DrawPointsLayer
                size={here}
                points={tool.points}
                color={tool.fields.color}
                dashed={!!tool.fields.dashed}
                stops={viewing.off.has("pins") ? undefined : stopsOf(here)}
                onPoints={(points) => setTool({ ...tool, points })}
                onFinish={() => finishRoute()}
              />
            )}
            {tool?.kind === "drawArea" && here && (
              <DrawPointsLayer
                size={here}
                points={tool.points}
                color={AREA_COLOR}
                closed
                onPoints={(points) => setTool({ ...tool, points })}
                onFinish={finish}
              />
            )}
            {tool?.kind === "leaveOut" && leavingOut && here && (
              <DrawLeaveOut
                size={here}
                layer={leavingOut}
                points={tool.points}
                onPoints={(points) => setTool({ ...tool, points })}
                onFinish={finish}
              />
            )}
            {clickingSea && here && (
              <ClickSea
                size={here}
                layer={clickingSea}
                onPick={(p) =>
                  run(
                    "Click on the sea",
                    showSea(here.id, clickingSea.id, [...seaClicks(clickingSea), p]),
                  )
                }
              />
            )}
            {drawingSound && here && (
              <DrawPointsLayer
                size={here}
                points={drawingSound.points}
                color={SOUND_COLOR}
                closed
                onPoints={(points) => setTool({ ...drawingSound, points })}
                onFinish={finish}
              />
            )}
            {painting?.by === "shape" && here && (
              <DrawPointsLayer
                size={here}
                points={painting.points}
                color="#f4ead2"
                closed
                onPoints={(points) => setTool({ ...painting, points })}
                onFinish={finish}
              />
            )}
            {painting?.by === "brush" && here && (
              <FogBrush
                size={here}
                radius={painting.radius}
                covers={painting.how === "cover"}
                onStroke={(points) => paint(strokeShape(points, painting.radius))}
              />
            )}
            {placing && here && (
              <AlignLayer
                key={placing.id}
                map={{ ...here, ...pictureOnly(placing) }}
                imageUrl={(src) =>
                  blend.tools.picture(here.id, placing.id)?.url ??
                  imageUrl(layerPath(cmd.findMap(set, here.id)!.world, src))
                }
                rect={{ ...placing, rotation: 0 }}
                view={viewSize}
                mode="drag"
                opacity={1}
                mayStretch
                mayTurn={false}
                onChange={({ x, y, width, height }) =>
                  run("Place a picture", updateLayer(here.id, placing.id, { x, y, width, height }))
                }
                onModeDone={() => {}}
                onMatchStep={() => {}}
              />
            )}
            {align && aligned && rect && !alignLost && (
              <AlignLayer
                key={align.mapId}
                map={aligned.map}
                imageUrl={(src) => {
                  const layer = aligned.map.layers.find((l) => l.src === src);
                  const blended = layer && blend.tools.picture(align.mapId, layer.id)?.url;
                  return blended ?? imageUrl(layerPath(aligned.world, src));
                }}
                rect={rect}
                view={viewSize}
                mode={align.mode}
                opacity={opacity}
                mayStretch={aligned.map.parent !== undefined}
                onChange={setRect}
                onModeDone={() => setTool({ ...align, mode: "drag", matchStep: 0 })}
                onMatchStep={(matchStep) => setTool({ ...align, matchStep })}
              />
            )}
          </AtlasCanvas>
          {/* Beside the zoom buttons. The tools go under the key where there is no room beside it. */}
          <div className="pointer-events-none absolute left-[56px] right-3 top-3 z-map-control flex flex-wrap items-start gap-2">
            <MapKey
              campaign={campaigns.find((c) => c.id === campaign)?.name ?? null}
              onMap={!!here}
              onShowAll={() => chooseCampaign("")}
            />
            {here && (
              <ViewTools
                ruler={tool?.kind === "ruler"}
                view={viewing}
                onRuler={() => setTool(tool?.kind === "ruler" ? null : { kind: "ruler" })}
                onView={setViewing}
              />
            )}
            <StillFoundHere
              key={`${viewId} ${campaign}`}
              campaign={campaigns.find((c) => c.id === campaign)?.name ?? ""}
              notes={searchOnlyHere}
              onHide={(note) => hideNote(note, campaign)}
            />
          </div>
          {noPanel && (
            <Button
              size="sm"
              variant="secondary"
              className="absolute bottom-3 right-3 z-map-control"
              autoFocus
              onClick={() => setPanelAway(false)}
            >
              Show the panel
            </Button>
          )}
        </main>
        <aside
          id={DETAILS_ID}
          tabIndex={-1}
          aria-label="Details"
          data-wide={wide}
          className={`${noPanel ? "hidden" : narrow ? "flex min-w-0 flex-col" : "shrink-0"} ${wide ? "w-[28rem] xl:w-[34rem]" : "w-80 xl:w-[21rem]"} border-l bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
        >
          {narrow && (
            <Button
              size="sm"
              variant="secondary"
              className="m-2 shrink-0"
              onClick={() => setPanelAway(true)}
            >
              Show the map
            </Button>
          )}
          <div className={narrow ? "min-h-0 flex-1" : "h-full"}>
            <BlendContext.Provider value={blend.tools}>{panel()}</BlendContext.Provider>
          </div>
        </aside>
      </div>
      {finding && (
        <Finder entries={finderEntries()} from={finding.from} onClose={() => setFinding(null)} />
      )}
      {showing && set.campaigns.has(showing.campaign) && (
        <ShowManyDialog
          atlas={{ set, notes: state.notes, texts: state.texts }}
          campaign={showing.campaign}
          mapId={showing.mapId}
          pins={showing.pins}
          load={noteActions.load}
          alsoTable={tableToo(table.info, showing.campaign)}
          onShow={(plan) => showMany(plan, set.campaigns.get(showing.campaign)!.name, showing.done)}
          onGo={(mapId) => {
            setShowing(null);
            setTool(null);
            open(mapId);
          }}
          onClose={() => setShowing(null)}
        />
      )}
      {showingMap && mapPlan && (
        <ShowMapDialog
          plan={mapPlan}
          to={set.campaigns.get(showingMap.campaign)!.name}
          alsoTable={tableToo(table.info, showingMap.campaign)}
          onShow={(plan) => showMap(plan, set.campaigns.get(showingMap.campaign)!.name)}
          onClose={() => setShowingMap(null)}
        />
      )}
      {asking && asked && (
        <ConfirmDelete
          name={asked.name}
          what={`${
            askedCount > 0
              ? `The ${askedCount === 1 ? "map" : `${askedCount} maps`} inside it and everything on them go too.`
              : "Its pins, routes and areas go too."
          } Your notes stay.`}
          submit="Delete map"
          onDelete={() => doRemove(asking)}
          onClose={() => setAsking(null)}
        />
      )}
      {askedCampaign && (
        <ConfirmDelete
          name={askedCampaign.name}
          what="Its fog and what you chose to show its players go too. Your maps and notes stay. If its players have a site of their own, that stays online as it is until you take it down: docs/PRIVATE-HOSTING.md, part 10, says how."
          submit="Delete campaign"
          onDelete={() => {
            if (run("Delete campaign", cmd.deleteCampaign(askedCampaign.id)))
              sayDeleted(`${askedCampaign.name} is deleted. Your maps and notes stay.`);
          }}
          onClose={() => setAskingCampaign(null)}
        />
      )}
    </div>
  );
}

/** One picture as if it were a whole map, for the handles of `AlignLayer`. */
const pictureOnly = (l: LayerV2) => ({
  width: l.width,
  height: l.height,
  layers: [{ ...l, x: 0, y: 0 }],
});

const wholeMap = ({ width, height }: { width: number; height: number }): Point[] => [
  [0, 0],
  [width, 0],
  [width, height],
  [0, height],
];

function breadcrumbOf(tree: ReturnType<typeof buildEditorTree>, viewId: string | null) {
  return viewId === null ? [{ kind: "ocean" as const }] : breadcrumb(tree, viewId);
}
