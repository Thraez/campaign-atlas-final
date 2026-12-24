/**
 * Fog tab — toggle, color, and visual reveal authoring.
 *
 * Drawing happens on the map via FogLayer; this panel owns the toggles, the
 * reveal list, and convenience actions ("reveal selected region/route/pin").
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Pen, Circle as CircleIcon, Trash2, RotateCcw, Crosshair, Eye, EyeOff } from "lucide-react";
import type { AtlasProject, MapDocument } from "@/atlas/content/schema";
import type { RegionDraftAPI } from "@/atlas/regions/useRegionDraft";
import type { RouteDraftAPI } from "@/atlas/routes/useRouteDraft";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TabFrame } from "./TabFrame";
import { ValidationChips } from "./ValidationChips";
import { ConfirmDialog } from "./ConfirmDialog";
import { dumpYaml } from "@/atlas/yaml/dump";
import { fogToYamlObject, type FogDraftAPI } from "@/atlas/fog/useFogDraft";

const NEEDS_AREA = "Need at least 3 points that aren't all on one line.";
const NEEDS_CENTER = "Click a center first, and use a radius of at least 1.";
const NO_AREA = "Nothing revealed: that shape has no area. Try a larger size.";

interface Props {
  map: MapDocument;
  project: AtlasProject;
  api: FogDraftAPI;
  /** Optional cross-tab APIs so we can reveal from existing geometry. */
  regionApi?: RegionDraftAPI;
  routeApi?: RouteDraftAPI;
  showFogPreview: boolean;
  setShowFogPreview: (v: boolean) => void;
  blockingCount?: number;
  warningCount?: number;
}

export function FogTab({
  map,
  project,
  api,
  regionApi,
  routeApi,
  showFogPreview,
  setShowFogPreview,
  blockingCount,
  warningCount,
}: Props) {
  const {
    fog,
    dirty,
    dirtyCount,
    setEnabled,
    setColor,
    tool,
    setTool,
    draftPoints,
    addDraftPoint: _addDraftPoint,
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
    issues,
  } = api;
  void _addDraftPoint;
  const [advancedYaml, setAdvancedYaml] = useState(false);
  const [circleRadius, setCircleRadius] = useState(500);
  const [pinRadius, setPinRadius] = useState(800);
  const [routePadding, setRoutePadding] = useState(200);
  const [pinId, setPinId] = useState("");

  const yamlBlock = useMemo(
    () => dumpYaml({ maps: [{ id: map.id, fog: fogToYamlObject(fog) }] }),
    [fog, map.id],
  );

  // Polygon tools (reveal + fog) share one key map; circle tools share another.
  // The only differences are which finish runs and that Backspace (remove last
  // point) applies to polygons only — circles have a single anchor, so there is
  // nothing to walk back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      const isPolygonTool = tool === "polygon" || tool === "fog-polygon";
      const isCircleTool = tool === "circle" || tool === "fog-circle";
      if (!isPolygonTool && !isCircleTool) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (isPolygonTool) {
          if (!finishDraftPolygon()) toast.warning(NEEDS_AREA);
        } else {
          if (!finishDraftCircle(circleRadius)) toast.warning(NEEDS_CENTER);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelDraw();
      } else if (e.key === "Backspace" && isPolygonTool) {
        e.preventDefault();
        removeLastDraftPoint();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool, finishDraftPolygon, finishDraftCircle, cancelDraw, removeLastDraftPoint, circleRadius]);

  const placementsByEntity = useMemo(() => {
    const m = new Map<string, [number, number]>();
    for (const p of project.placements) if (p.mapId === map.id) m.set(p.entityId, [p.x, p.y]);
    return m;
  }, [project.placements, map.id]);

  return (
    <TabFrame
      title="Fog of war"
      builtFromYamlCount={map.fog?.reveals.length ?? 0}
      localDraftCount={dirtyCount}
      blockingCount={blockingCount}
      warningCount={warningCount}
      rawYamlPreview={advancedYaml ? yamlBlock : undefined}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between rounded-md border border-border p-2">
          <div>
            <div className="text-xs font-medium">Fog enabled</div>
            <div className="text-[10px] text-muted-foreground">
              Players see the map covered except inside reveals.
            </div>
          </div>
          <Switch checked={fog.enabled} onCheckedChange={setEnabled} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <Label className="text-[10px]">Preview fog on map</Label>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs gap-1"
            onClick={() => setShowFogPreview(!showFogPreview)}
          >
            {showFogPreview ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showFogPreview ? "Visible" : "Hidden"}
          </Button>
        </div>

        <div>
          <Label className="text-[10px]">Fog color (CSS)</Label>
          <Input
            value={fog.color ?? ""}
            placeholder="rgba(0,0,0,0.55)"
            onChange={(e) => setColor(e.target.value || undefined)}
            className="h-7 text-xs"
          />
        </div>

        {/* Drawing */}
        <div className="rounded-md border border-border p-2 space-y-2 bg-card/50">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Add reveal
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={tool === "polygon" ? "default" : "outline"}
              className="h-7 text-xs gap-1"
              onClick={() => (tool === "polygon" ? cancelDraw() : setTool("polygon"))}
            >
              <Pen className="h-3.5 w-3.5" /> Polygon
            </Button>
            <Button
              size="sm"
              variant={tool === "circle" ? "default" : "outline"}
              className="h-7 text-xs gap-1"
              onClick={() => (tool === "circle" ? cancelDraw() : setTool("circle"))}
            >
              <CircleIcon className="h-3.5 w-3.5" /> Circle
            </Button>
          </div>

          {tool === "polygon" && (
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground italic">
                Click on the map. Enter finishes, Esc cancels, Backspace removes last point. (
                {draftPoints.length} pts)
              </p>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="default"
                  className="h-6 text-xs"
                  onClick={() => {
                    if (!finishDraftPolygon()) toast.warning(NEEDS_AREA);
                  }}
                >
                  Finish
                </Button>
                <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={cancelDraw}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {tool === "circle" && (
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground italic">
                Click a center on the map. ({draftPoints.length === 0 ? "no anchor" : "anchor set"})
              </p>
              <div className="grid grid-cols-2 gap-1 items-end">
                <div>
                  <Label className="text-[10px]">Radius (px)</Label>
                  <Input
                    type="number"
                    value={circleRadius}
                    onChange={(e) => setCircleRadius(Number(e.target.value) || 0)}
                    className="h-6 text-xs"
                  />
                </div>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="default"
                    className="h-6 text-xs flex-1"
                    onClick={() => {
                      if (!finishDraftCircle(circleRadius)) toast.warning(NEEDS_CENTER);
                    }}
                  >
                    Add
                  </Button>
                  <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={cancelDraw}>
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Convenience reveals */}
          <div className="pt-1 border-t border-border space-y-1.5">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
              From existing geometry
            </div>
            {regionApi?.selectedId ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs w-full"
                onClick={() => {
                  const r = regionApi.effective.find((x) => x.id === regionApi.selectedId);
                  if (r) {
                    if (revealRegion(r)) toast.success(`Revealed region "${r.name}"`);
                    else toast.warning(NO_AREA);
                  }
                }}
              >
                Reveal selected region
              </Button>
            ) : (
              <p className="text-[10px] text-muted-foreground italic">
                Select a region in the Regions tab to reveal it.
              </p>
            )}

            {routeApi?.selectedId ? (
              <div className="flex gap-1">
                <Input
                  type="number"
                  value={routePadding}
                  onChange={(e) => setRoutePadding(Number(e.target.value) || 0)}
                  className="h-7 text-xs w-20"
                  placeholder="pad"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs flex-1"
                  onClick={() => {
                    const r = routeApi.effective.find((x) => x.id === routeApi.selectedId);
                    if (r) {
                      const pts = routeApi.resolveRoute(r);
                      if (revealAroundRoute(r, pts, routePadding))
                        toast.success(`Revealed around route "${r.name}"`);
                      else toast.warning(NO_AREA);
                    }
                  }}
                >
                  Reveal around route
                </Button>
              </div>
            ) : (
              <p className="text-[10px] text-muted-foreground italic">
                Select a route in the Routes tab to reveal around it.
              </p>
            )}

            <div className="flex gap-1 items-end">
              <div className="flex-1">
                <Label className="text-[10px]">Pin entity</Label>
                <Input
                  list="atlas-entity-ids"
                  value={pinId}
                  onChange={(e) => setPinId(e.target.value)}
                  className="h-7 text-xs"
                  placeholder="entity id"
                />
              </div>
              <div>
                <Label className="text-[10px]">Radius</Label>
                <Input
                  type="number"
                  value={pinRadius}
                  onChange={(e) => setPinRadius(Number(e.target.value) || 0)}
                  className="h-7 text-xs w-20"
                />
              </div>
              <Select onValueChange={(v) => setPinId(v)}>
                <SelectTrigger className="h-7 text-xs w-20">
                  <SelectValue placeholder="pick" />
                </SelectTrigger>
                <SelectContent>
                  {Array.from(placementsByEntity.keys()).map((eid) => (
                    <SelectItem key={eid} value={eid} className="text-xs">
                      {project.entities.find((e) => e.id === eid)?.title ?? eid}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs w-full"
              onClick={() => {
                const c = placementsByEntity.get(pinId);
                if (!c) {
                  toast.error("Entity has no placement on this map.");
                  return;
                }
                if (revealAroundPin(c, pinRadius)) toast.success("Revealed around pin");
                else toast.warning(NO_AREA);
              }}
            >
              Reveal around pin
            </Button>
          </div>
        </div>

        {/* Draw fog */}
        <div className="rounded-md border border-border p-2 space-y-2 bg-card/50">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Draw fog</div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={tool === "fog-polygon" ? "default" : "outline"}
              className="h-7 text-xs gap-1"
              onClick={() => (tool === "fog-polygon" ? cancelDraw() : setTool("fog-polygon"))}
            >
              <Pen className="h-3.5 w-3.5" /> Polygon
            </Button>
            <Button
              size="sm"
              variant={tool === "fog-circle" ? "default" : "outline"}
              className="h-7 text-xs gap-1"
              onClick={() => (tool === "fog-circle" ? cancelDraw() : setTool("fog-circle"))}
            >
              <CircleIcon className="h-3.5 w-3.5" /> Circle
            </Button>
          </div>
          {tool === "fog-polygon" && (
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground italic">
                Click on the map to add fog. Enter finishes, Esc cancels. ({draftPoints.length} pts)
              </p>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="default"
                  className="h-6 text-xs"
                  onClick={() => {
                    if (!finishDraftPolygon()) toast.warning(NEEDS_AREA);
                  }}
                >
                  Finish
                </Button>
                <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={cancelDraw}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {tool === "fog-circle" && (
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground italic">
                Click a center on the map. ({draftPoints.length === 0 ? "no anchor" : "anchor set"})
              </p>
              <div className="grid grid-cols-2 gap-1 items-end">
                <div>
                  <Label className="text-[10px]">Radius (px)</Label>
                  <Input
                    type="number"
                    value={circleRadius}
                    onChange={(e) => setCircleRadius(Number(e.target.value) || 0)}
                    className="h-6 text-xs"
                  />
                </div>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="default"
                    className="h-6 text-xs flex-1"
                    onClick={() => {
                      if (!finishDraftCircle(circleRadius)) toast.warning(NEEDS_CENTER);
                    }}
                  >
                    Add
                  </Button>
                  <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={cancelDraw}>
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          )}
          <div>
            <Label htmlFor="fog-feather-px" className="text-[10px]">
              Soft edge (px)
            </Label>
            <Input
              id="fog-feather-px"
              type="number"
              value={fog.featherPx ?? 16}
              onChange={(e) => setFeatherPx(Number(e.target.value) || 0)}
              className="h-7 text-xs"
              min={0}
            />
          </div>
        </div>

        {/* Validation chips (fog reveals are anonymous → no per-chip selection) */}
        <ValidationChips issues={issues} />

        {/* Reveal list */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label className="text-[10px]">Reveals ({fog.reveals.length})</Label>
            {fog.reveals.length > 0 && (
              <ConfirmDialog
                trigger={
                  <Button size="sm" variant="ghost" className="h-6 text-[10px] text-destructive">
                    Clear all
                  </Button>
                }
                title="Clear all reveals?"
                description="This can't be undone."
                confirmLabel="Clear all"
                onConfirm={clearReveals}
              />
            )}
          </div>
          {fog.reveals.length === 0 && (
            <p className="text-[10px] text-muted-foreground italic">
              No reveals yet — the entire map is covered.
            </p>
          )}
          {fog.reveals.map((poly, i) => (
            <div
              key={i}
              className="flex items-center gap-1 px-2 py-1 rounded border border-border bg-card/30"
            >
              <span className="text-[10px] flex-1">
                Reveal #{i + 1} · {poly.length} pts
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-5 w-5 p-0 text-destructive"
                onClick={() => removeReveal(i)}
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          ))}
        </div>

        {/* Fog shapes list */}
        {(fog.conceals?.length ?? 0) > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label className="text-[10px]">Fog shapes ({fog.conceals!.length})</Label>
              <ConfirmDialog
                trigger={
                  <Button size="sm" variant="ghost" className="h-6 text-[10px] text-destructive">
                    Clear all
                  </Button>
                }
                title="Clear all fog shapes?"
                description="This can't be undone."
                confirmLabel="Clear all"
                onConfirm={clearConceals}
              />
            </div>
            {fog.conceals!.map((poly, i) => (
              <div
                key={i}
                className="flex items-center gap-1 px-2 py-1 rounded border border-border bg-card/30"
              >
                <span className="text-[10px] flex-1">
                  Fog #{i + 1} · {poly.length} pts
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-5 w-5 p-0 text-destructive"
                  onClick={() => removeConceal(i)}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {dirty && (
          <Button size="sm" variant="ghost" onClick={reset} className="h-7 text-xs gap-1">
            <RotateCcw className="h-3.5 w-3.5" /> Discard local
          </Button>
        )}

        <div className="pt-1 border-t border-border">
          <Button
            size="sm"
            variant="ghost"
            className="h-6 text-[10px] gap-1"
            onClick={() => setAdvancedYaml((v) => !v)}
          >
            <Crosshair className="h-3 w-3" /> {advancedYaml ? "Hide" : "Show"} advanced YAML preview
          </Button>
        </div>
      </div>
    </TabFrame>
  );
}
