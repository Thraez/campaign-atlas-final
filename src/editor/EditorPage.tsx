/**
 * The new editor (`/atlas/edit-next`, ADR-0005 and ADR-0006): the shared
 * canvas in the middle, tasks on the left, the inspector or the open task on
 * the right. Beside the old editor until cutover.
 *
 * EDITOR-ONLY: routed behind `__INCLUDE_EDITOR__` in `src/App.tsx`; the
 * folder is in `src/test/helpers/editorOnlyPaths.ts`.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { AtlasCanvas, type CanvasCamera, type CanvasView } from "@/atlas/canvas/AtlasCanvas";
import { boxOf, placementCorners } from "@/atlas/canvas/canvasGeometry";
import { AtlasLoader } from "@/atlas/content/AtlasLoader";
import type { Point } from "@/atlas/content/schema";
import { breadcrumb } from "@/atlas/ocean/mapTree";
import { editorApi, imageUrl, type EditorNote } from "./api";
import { AlignLayer, type AlignMode } from "./canvas/AlignLayer";
import { MapItems, type Selection } from "./canvas/MapItems";
import { ClickLayer, DrawRouteLayer, EmptyClickLayer } from "./canvas/ToolLayers";
import "./editor.css";
import * as cmd from "./model/commands";
import type { Rect } from "./model/rect";
import { buildEditorTree, layerPath } from "./model/tree";
import { campaignVerdicts } from "./model/verdicts";
import { AddMapPanel, type AddMapRequest } from "./panels/AddMapPanel";
import { AlignPanel } from "./panels/AlignPanel";
import { DrawRoutePanel } from "./panels/DrawRoutePanel";
import { Inspector } from "./panels/Inspector";
import { MapTreePanel } from "./panels/MapTreePanel";
import { PlacePinPanel } from "./panels/PlacePinPanel";
import { usualSpeed } from "./panels/RouteFields";
import { TaskBar, type Task } from "./shell/TaskBar";
import { TopBar } from "./shell/TopBar";
import { EditorStore, type EditorState } from "./store";

type Tool =
  | { kind: "addMap" }
  | { kind: "tree" }
  | { kind: "placePin"; note: string | null }
  | { kind: "drawRoute"; points: Point[]; fields: cmd.RouteFields }
  | { kind: "align"; mapId: string; mode: AlignMode; matchStep: number };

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

  useEffect(() => {
    document.title = "Atlas editor";
    void store.load();
    const leave = (e: BeforeUnloadEvent) => {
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

  if (state.status === "loading") return <AtlasLoader />;
  if (state.status === "error") {
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="font-display text-xl">The editor can't open the atlas</h1>
        <p className="max-w-prose text-sm text-muted-foreground">{state.message}</p>
        <Button onClick={() => void store.load()}>Try again</Button>
      </main>
    );
  }
  return <Editor store={store} state={state} />;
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

function Editor({ store, state }: { store: EditorStore; state: Ready }) {
  const { set } = state;
  const [view, setView] = useState<CanvasView>({ kind: "ocean" });
  const [camera, setCamera] = useState<CanvasCamera>("fit");
  const [glide, setGlide] = useState(0);
  const [tool, setTool] = useState<Tool | null>(null);
  const [picked, setPicked] = useState<Selection | null>(null);
  const [campaign, setCampaign] = useState("");
  const [opacity, setOpacity] = useState(0.6);
  const [asking, setAsking] = useState<Selection | null>(null);
  const stage = useRef<HTMLDivElement>(null);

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
  const verdictsFor = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof campaignVerdicts>>();
    return (id: string) => {
      const v = cache.get(id) ?? campaignVerdicts(set, state.notes, id);
      cache.set(id, v);
      return v;
    };
  }, [set, state.notes]);
  const verdicts = campaign ? verdictsFor(campaign) : null;

  const viewId = here?.id ?? null;
  const omit = align && !alignLost ? align.mapId : undefined;
  const tree = useMemo(
    () =>
      buildEditorTree(set, imageUrl, {
        omit,
        // The map on screen stays clear: it is being worked on.
        hidden: (id) => id !== viewId && !!verdicts?.map(id),
      }),
    [set, omit, verdicts, viewId],
  );
  const placed = useMemo(
    () => new Set(cmd.allMaps(set).flatMap(({ map }) => (map.pins ?? []).map((p) => p.note))),
    [set],
  );
  const unplaced = useMemo(
    () => state.notes.filter((n: EditorNote) => !placed.has(n.id)),
    [state.notes, placed],
  );

  const run = useCallback(
    (label: string, command: cmd.Command): boolean => {
      const problem = store.run(label, command);
      if (problem) toast.error(problem);
      return problem === null;
    },
    [store],
  );

  const open = useCallback((mapId: string | null) => {
    setView(mapId === null ? { kind: "ocean" } : { kind: "map", mapId });
    setCamera("fit");
    setGlide((g) => g + 1);
    setPicked(null);
    setTool((t) => (t?.kind === "tree" || t?.kind === "placePin" ? t : null));
  }, []);

  /** Show the map on what it sits on, with the handles. */
  const startAlign = useCallback(
    (mapId: string) => {
      const now = store.getState();
      if (now.status !== "ready") return;
      const parent = cmd.findMap(now.set, mapId)?.map.parent;
      const r = alignRect(now, mapId);
      if (!r) return;
      setPicked(null);
      setView(parent === undefined ? { kind: "ocean" } : { kind: "map", mapId: parent });
      setCamera(cameraOn(r, stage.current));
      setTool({ kind: "align", mapId, mode: "drag", matchStep: 0 });
    },
    [store],
  );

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

  const addMap = async (r: AddMapRequest): Promise<string | null> => {
    const before = store.getState();
    if (before.status !== "ready") return "The atlas isn't loaded.";
    const where = r.where;
    const world =
      where.kind === "inside"
        ? cmd.findMap(before.set, where.parent)?.world
        : "id" in where.world
          ? where.world.id
          : cmd.newWorldId(before.set, before.folders, where.world.newName);
    if (!world) return "That map is gone.";
    let image;
    try {
      image = await store.upload(world, r.file);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    const now = store.getState();
    if (now.status !== "ready") return "The atlas isn't loaded.";
    const id = cmd.newMapId(now.set, r.name);
    // Where the DM is looking, when that is where the map goes.
    const at =
      camera !== "fit" && viewId === (where.kind === "inside" ? where.parent : null)
        ? camera.center
        : undefined;
    const problem = store.run(
      `Add ${r.name}`,
      cmd.addMap({
        id,
        name: r.name,
        image,
        scale: r.scaleFor(image.width),
        where:
          where.kind === "inside"
            ? { kind: "inside", parent: where.parent, at }
            : {
                kind: "ocean",
                world: {
                  id: world,
                  newName: "newName" in where.world ? where.world.newName : undefined,
                },
                at,
              },
      }),
    );
    if (problem) {
      await store.discard(image);
      return problem;
    }
    startAlign(id);
    return null;
  };

  const doRemove = (s: Selection) => {
    const map = cmd.findMap(set, s.mapId)?.map;
    if (!map) return;
    if (s.kind === "map") {
      if (run(`Delete ${map.name}`, cmd.deleteMap(map.id)) && viewId === map.id) {
        open(map.parent ?? null);
      }
    } else if (s.kind === "pin") {
      const routes = cmd.routesAtPin(map, s.index).map((r) => r.name);
      if (run("Delete pin", cmd.deletePin(map.id, s.index)) && routes.length > 0) {
        toast(
          `${routes.join(", ")} stopped at this pin. The line stays, but it is DM only now: pick it to show it to players again.`,
        );
      }
    } else run("Delete route", cmd.deleteRoute(map.id, s.routeId));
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

  const finishRoute = () => {
    if (tool?.kind !== "drawRoute" || !here) return;
    if (tool.points.length < 2) return;
    const id = cmd.newRouteId(set, tool.fields.name);
    if (run(`Add ${tool.fields.name}`, cmd.addRoute(here.id, id, tool.fields, tool.points))) {
      setTool(null);
      setPicked({ kind: "route", mapId: here.id, routeId: id });
    }
  };

  const pickTask = (t: Task) => {
    if (tool?.kind === t) return setTool(null);
    setPicked(null);
    if (t === "placePin") setTool({ kind: "placePin", note: null });
    else if (t === "drawRoute") {
      if (!here) return;
      setTool({
        kind: "drawRoute",
        points: [],
        fields: {
          name: "New route",
          mode: "foot",
          speed: usualSpeed("foot", here.scale.unitLabel),
        },
      });
    } else setTool({ kind: t });
  };

  // Keys. Through a ref, so the listener is added once and sees this render.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      const typing = !!el?.closest(
        "input:not([type=range]):not([type=checkbox]), textarea, select",
      );
      if (asking) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        // The points of a route being drawn aren't in the store yet.
        if (tool?.kind === "drawRoute" && tool.points.length > 0) {
          if (!e.shiftKey) setTool({ ...tool, points: tool.points.slice(0, -1) });
        } else if (e.shiftKey) store.redo();
        else store.undo();
      } else if (e.key === "Escape") {
        if (tool) setTool(align && align.mode !== "drag" ? { ...align, mode: "drag" } : null);
        else setPicked(null);
      } else if (
        e.key === "Enter" &&
        tool?.kind === "drawRoute" &&
        !typing &&
        !el?.closest("button")
      ) {
        finishRoute();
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

  const overlaps = useMemo(() => {
    if (!align || !rect || here) return [];
    const box = boxOf(placementCorners({ map: "", ...rect, scale: 1 }, rect))!;
    return tree.roots.flatMap((n) => {
      const b = n.placement && boxOf(placementCorners(n.placement, n.map));
      const over =
        b && b.minX < box.maxX && b.maxX > box.minX && b.minY < box.maxY && b.maxY > box.minY;
      return over ? [n.map.name] : [];
    });
  }, [align, rect, here, tree]);

  const viewSize = here ?? set.atlas.ocean;
  // Tools that use clicks on the canvas keep it on this view.
  const clicking =
    !!align || tool?.kind === "drawRoute" || (tool?.kind === "placePin" && !!tool.note && !!here);
  const asked = asking && cmd.findMap(set, asking.mapId)?.map;
  const askedCount = asked ? cmd.subtree(set, asked.id).size - 1 : 0;

  const panel = () => {
    if (align && aligned && rect) {
      return (
        <AlignPanel
          map={aligned.map}
          parentName={here?.name ?? null}
          rect={rect}
          overlaps={overlaps}
          mode={align.mode}
          matchStep={align.matchStep}
          opacity={opacity}
          onMode={(mode) => setTool({ ...align, mode, matchStep: 0 })}
          onOpacity={setOpacity}
          onRect={setRect}
          onEnterZoom={(enterZoom) =>
            run("Set where it opens", cmd.updateMap(align.mapId, { enterZoom }))
          }
          onDone={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "addMap") {
      return (
        <AddMapPanel
          set={set}
          here={viewId}
          isPublic={state.hosting === "public"}
          onAdd={addMap}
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
          onOpen={open}
          onNest={(id, parent) => {
            if (cmd.findMap(set, id)?.map.parent === parent) return;
            if (run("Move map", cmd.nestMap(id, parent))) startAlign(id);
          }}
          onToOcean={(id) => {
            if (cmd.findMap(set, id)?.map.parent === undefined) return;
            if (run("Move map", cmd.moveToOcean(id))) startAlign(id);
          }}
          onPlaceNote={(note) => setTool({ kind: "placePin", note })}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "placePin") {
      return (
        <PlacePinPanel
          notes={state.notes}
          mapName={here?.name ?? null}
          placed={placed}
          picked={tool.note}
          onPick={(note) => setTool({ ...tool, note })}
          onClose={() => setTool(null)}
        />
      );
    }
    if (tool?.kind === "drawRoute" && here) {
      return (
        <DrawRoutePanel
          mapName={here.name}
          scale={here.scale}
          points={tool.points}
          fields={tool.fields}
          onFields={(patch) => {
            setTool({ ...tool, fields: { ...tool.fields, ...patch } });
            return true;
          }}
          onUndoPoint={() => setTool({ ...tool, points: tool.points.slice(0, -1) })}
          onFinish={finishRoute}
          onClose={() => setTool(null)}
        />
      );
    }
    return (
      <Inspector
        set={set}
        notes={notes}
        verdictsFor={verdictsFor}
        selection={picked ?? (viewId ? { kind: "map", mapId: viewId } : null)}
        actions={{ run, open, align: startAlign, select: setPicked, remove }}
      />
    );
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden [color-scheme:dark]">
      <TopBar
        crumbs={breadcrumbOf(tree, viewId)}
        campaigns={set.atlas.campaigns.map((id) => ({
          id,
          name: set.campaigns.get(id)?.name ?? id,
        }))}
        campaign={campaign}
        save={state.save}
        undo={state.undo}
        redo={state.redo}
        onOpen={open}
        onTree={() => pickTask("tree")}
        onCampaign={setCampaign}
        onUndo={() => store.undo()}
        onRedo={() => store.redo()}
        onRetry={() => void store.flush()}
        onReload={() => void store.reload()}
        onKeepMine={() =>
          void store.keepMine().then((problem) => {
            if (problem) toast.error(problem);
          })
        }
      />
      <div className="flex min-h-0 flex-1">
        <TaskBar
          active={tool && tool.kind !== "align" ? tool.kind : null}
          onOcean={!here}
          onPick={pickTask}
        />
        <main ref={stage} className="relative isolate min-w-0 flex-1">
          <AtlasCanvas
            tree={tree}
            view={here ? view : { kind: "ocean" }}
            camera={camera}
            onCameraChange={setCamera}
            glide={glide}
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
            {here && (
              <MapItems
                map={here}
                notes={notes}
                verdicts={verdicts}
                selection={picked}
                still={clicking}
                onSelect={(s) => {
                  setTool(null);
                  setPicked(s);
                }}
                onMovePin={(i, p) => run("Move pin", cmd.movePin(here.id, i, p))}
                onMoveWaypoint={(id, i, p) =>
                  run("Move route point", cmd.moveWaypoint(here.id, id, i, p))
                }
              />
            )}
            {!clicking && <EmptyClickLayer onClick={() => setPicked(null)} />}
            {tool?.kind === "placePin" && tool.note && here && (
              <ClickLayer
                size={here}
                onPick={(p) => {
                  const index = here.pins?.length ?? 0;
                  if (!run("Place pin", cmd.addPin(here.id, tool.note!, p))) return;
                  setTool(null);
                  setPicked({ kind: "pin", mapId: here.id, index });
                }}
              />
            )}
            {tool?.kind === "drawRoute" && here && (
              <DrawRouteLayer
                size={here}
                points={tool.points}
                color={tool.fields.color}
                dashed={!!tool.fields.dashed}
                onPoints={(points) => setTool({ ...tool, points })}
                onFinish={finishRoute}
              />
            )}
            {align && aligned && rect && !alignLost && (
              <AlignLayer
                key={align.mapId}
                map={aligned.map}
                imageUrl={(src) => imageUrl(layerPath(aligned.world, src))}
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
        </main>
        <aside aria-label="Details" className="w-80 shrink-0 border-l bg-card">
          {panel()}
        </aside>
      </div>
      <AlertDialog open={!!asked} onOpenChange={(o) => !o && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {asked?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {askedCount > 0
                ? `The ${askedCount === 1 ? "map" : `${askedCount} maps`} inside it and everything on them go too. `
                : "Its pins, routes and areas go too. "}
              Your notes stay. You can undo this.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (asking) doRemove(asking);
                setAsking(null);
              }}
            >
              Delete map
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function breadcrumbOf(tree: ReturnType<typeof buildEditorTree>, viewId: string | null) {
  return viewId === null ? [{ kind: "ocean" as const }] : breadcrumb(tree, viewId);
}
