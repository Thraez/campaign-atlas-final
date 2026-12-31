/** The inspector (ADR-0006, E9): what is picked, or the map on screen. */
import type { ReactNode } from "react";
import { Copy, Eye, Globe, List, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EntityVisibility } from "@/atlas/content/schema";
import type { MapState, MapV2, PinV2, RegionV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import {
  DEFAULT_REGION_FILL_OPACITY,
  DEFAULT_REGION_STROKE_OPACITY,
} from "@/atlas/map/featureStyle";
import type { EditorNote } from "../api";
import type { Selection } from "../canvas/MapItems";
import * as cmd from "../model/commands";
import { leadsToMap, noteOfMap } from "../model/noteCommands";
import { routePoints } from "../model/routePoints";
import type { Verdicts } from "../model/verdicts";
import { resizeOcean } from "../model/world";
import { hasBlended, hasFlowing } from "../model/blend";
import { SeaPanel } from "../blend/SeaPanel";
import { RouteLength } from "./DrawRoutePanel";
import { AREA_COLOR } from "../canvas/Area";
import { InsideList } from "./AreaPanels";
import { AreaPlace } from "./AreaPlace";
import type { MapEdits } from "../useMapEdits";
import {
  ColorInput,
  Field,
  Fold,
  Group,
  Hint,
  NumberField,
  Panel,
  Problem,
  RangeField,
  SelectField,
  TextField,
} from "./fields";
import { FirstSteps } from "./FirstSteps";
import { PinLook } from "./PinLook";
import { PinOpensMap } from "./PinOpensMap";
import { MapSettings } from "./MapSettings";
import { MapTick, type TickProps } from "./MapTick";
import { MapWidth } from "./MapWidth";
import { campaignName, typeName, type NoteActions, type NoteView } from "./noteUi";
import { PlaceNote } from "./PlaceNote";
import { RouteFields } from "./RouteFields";
import { RoutePoints, RouteWords } from "./RoutePoints";
import { OceanSoundFold, SoundInspector } from "./SoundPanels";
import { WhoSees } from "./WhoSees";
import { WhoSeesNote } from "./WhoSeesNote";
import type { MapPlan } from "../model/showMap";
import { say } from "../shell/say";

export interface InspectorActions {
  run: (label: string, c: cmd.Command) => boolean;
  open: (mapId: string | null) => void;
  align: (mapId: string) => void;
  /** Open the pictures the map in view is made of. */
  layers: (mapId: string) => void;
  /** Open a world's own settings. */
  world: (id: string) => void;
  select: (s: Selection | null) => void;
  edits: MapEdits;
  /** Open the list of what is on the map in view. */
  list: () => void;
  /** Add a map of the place this pin marks. */
  addMap: (mapId: string, pin: PinV2) => void;
  /** What showing a map to a campaign would do, or why it can't. */
  planMap: (campaign: string, mapId: string) => MapPlan | { why: string };
  /** Ask to show a map to a campaign's players. */
  showMap: (campaign: string, mapId: string) => void;
  /** What would still hide maps from a campaign once each is set to be seen. */
  whatHides: TickProps["whatHides"];
  /** Show a map to a campaign, asking first when more comes out with it, or hide it. */
  tickMap: TickProps["onTick"];
  /** Ask to show a pin and its note to a campaign's players. */
  show: (mapId: string, pin: PinV2, campaign: string) => void;
  /** Delete what is picked, asking first where it takes other things with it. */
  remove: (s: Selection) => void;
}

interface Props {
  /** The map on screen, or null for the ocean. */
  here: string | null;
  set: SourceSet;
  notes: ReadonlyMap<string, EditorNote>;
  verdictsFor: (campaign: string) => Verdicts;
  /** The campaign chosen at the top, or "". */
  campaign: string;
  actions: InspectorActions;
  noteView: NoteView;
  noteActions: NoteActions;
}

export function Inspector({ selection, ...p }: Props & { selection: Selection | null }) {
  const found = selection && cmd.findMap(p.set, selection.mapId);
  if (!selection || !found) return <OceanInspector {...p} />;
  if (selection.kind === "pin" && found.map.pins?.[selection.index]) {
    return <PinInspector {...p} map={found.map} world={found.world} index={selection.index} />;
  }
  if (selection.kind === "route" && found.map.routes?.some((r) => r.id === selection.routeId)) {
    return <RouteInspector {...p} map={found.map} routeId={selection.routeId} />;
  }
  if (selection.kind === "region") {
    const region = found.map.regions?.find((r) => r.id === selection.regionId);
    if (region) return <AreaInspector {...p} map={found.map} world={found.world} region={region} />;
  }
  if (selection.kind === "sound") {
    const sound = found.map.sound?.find((s) => s.id === selection.soundId);
    if (sound) {
      return (
        <SoundInspector
          key={sound.id}
          {...found}
          set={p.set}
          sound={sound}
          verdictsFor={p.verdictsFor}
          run={p.actions.run}
          onClose={() => p.actions.select(null)}
        >
          <RemoveButton label="Delete sound" onClick={() => p.actions.remove(selection)} />
        </SoundInspector>
      );
    }
  }
  return <MapInspector key={found.map.id} {...p} map={found.map} world={found.world} />;
}

function MapList({
  maps,
  actions,
  ticks,
}: {
  maps: MapV2[];
  actions: InspectorActions;
  /** Under each map: who sees it. */
  ticks?: (map: MapV2) => ReactNode;
}) {
  return (
    <ul className={ticks ? "space-y-3" : "space-y-1"}>
      {maps.map((m) => (
        <li key={m.id}>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 flex-1 justify-start px-2"
              onClick={() => actions.open(m.id)}
            >
              <span className="truncate">{m.name}</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => actions.align(m.id)}>
              Move
            </Button>
          </div>
          {ticks && <div className="space-y-1 px-2">{ticks(m)}</div>}
        </li>
      ))}
    </ul>
  );
}

function OceanInspector({ set, actions }: Props) {
  const top = set.atlas.onOcean.flatMap((p) => cmd.findMap(set, p.map)?.map ?? []);
  const { width, height } = set.atlas.ocean;
  const resize = (w: number | undefined, h: number | undefined) =>
    w !== undefined && h !== undefined && actions.run("Resize the ocean", resizeOcean(w, h));
  return (
    <Panel title="The ocean">
      <FirstSteps empty={top.length === 0} />
      <Group title="Maps on the ocean">
        {top.length > 0 ? (
          <MapList maps={top} actions={actions} />
        ) : (
          <Hint>None yet. Use Add map to put the first one here.</Hint>
        )}
      </Group>
      {set.atlas.worlds.length > 0 && (
        <Group title="Worlds">
          <ul className="space-y-1">
            {set.atlas.worlds.map((id) => (
              <li key={id}>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start px-2"
                  onClick={() => actions.world(id)}
                >
                  <Globe />{" "}
                  <span className="truncate">
                    Settings of {set.worlds.get(id)?.world.name ?? id}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </Group>
      )}
      <SeaPanel
        ocean={set.atlas.ocean}
        blended={hasBlended(set)}
        flows={hasFlowing(set)}
        run={actions.run}
      />
      <OceanSoundFold set={set} run={actions.run} />
      <Fold title="Size of the ocean">
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Width" value={width} onCommit={(w) => resize(w, height)} />
          <NumberField label="Height" value={height} onCommit={(h) => resize(width, h)} />
        </div>
        <Hint>In pixels. The maps stay where they are; room is added right and below.</Hint>
      </Fold>
    </Panel>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" className="w-full" onClick={onClick}>
      <Trash2 /> {label}
    </Button>
  );
}

function CopyButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" className="w-full" onClick={onClick}>
      <Copy /> {label}
    </Button>
  );
}

function MapInspector({
  here,
  set,
  verdictsFor,
  actions,
  noteView,
  noteActions,
  map,
  world,
}: Props & { map: MapV2; world: string }) {
  const { run } = actions;
  const away = map.id !== here;
  const inside = cmd.subtree(set, map.id);
  const update = (label: string, patch: cmd.MapPatch) => run(label, cmd.updateMap(map.id, patch));
  const children = cmd.allMaps(set).flatMap(({ map: m }) => (m.parent === map.id ? [m] : []));
  const at = { kind: "map", mapId: map.id } as const;
  const tick = (m: MapV2, beside: readonly string[], campaign: string) => (
    <MapTick
      key={campaign}
      set={set}
      verdictsFor={verdictsFor}
      whatHides={actions.whatHides}
      onTick={actions.tickMap}
      map={m}
      campaign={campaign}
      beside={beside}
    />
  );
  const ids = children.map((m) => m.id);
  return (
    <Panel title={map.name} onClose={away ? () => actions.select(null) : undefined}>
      {away && (
        <Button className="w-full" onClick={() => actions.open(map.id)}>
          Open this map
        </Button>
      )}
      <TextField
        label="Name"
        value={map.name}
        onCommit={(name) => update("Rename map", { name: name.trim() })}
      />
      <PlaceNote
        note={noteOfMap(noteView.notes, map, world)}
        view={noteView}
        actions={noteActions}
        whoSees={false}
        onWrite={() => {
          const made = noteActions.create({ world, title: map.name, type: "place", id: map.id });
          if (made) noteActions.edit(made.path);
        }}
      />
      <SelectField
        label="Where it sits"
        value={map.parent ?? ""}
        onChange={(v) => {
          const done = v
            ? run(`Move ${map.name}`, cmd.nestMap(map.id, v))
            : run(`Move ${map.name}`, cmd.moveToOcean(map.id));
          if (done) actions.align(map.id);
        }}
        options={[
          { value: "", label: "On the ocean" },
          ...(set.worlds.get(world)?.maps ?? [])
            .filter((m) => !inside.has(m.id))
            .map((m) => ({ value: m.id, label: `Inside ${m.name}` })),
        ]}
      />
      <Button
        variant="secondary"
        size="sm"
        className="w-full"
        onClick={() => actions.align(map.id)}
      >
        Move, resize or turn it
      </Button>
      <Button
        variant="secondary"
        size="sm"
        className="w-full"
        onClick={() => actions.layers(map.id)}
      >
        {map.layers.length === 1 ? "Its picture" : `Its ${map.layers.length} pictures`}
      </Button>
      {children.length > 0 && (
        <Group title="Maps inside it">
          <Hint>
            Tick a city, or another map in here, to let players zoom into it. They get the change
            the next time you publish.
          </Hint>
          <MapList
            maps={children}
            actions={actions}
            ticks={(m) => set.atlas.campaigns.map((c) => tick(m, ids, c))}
          />
        </Group>
      )}
      <WhoSees
        set={set}
        tick={map.parent === undefined ? undefined : (c) => tick(map, [map.id], c)}
        visibility={map.visibility}
        mapId={map.id}
        whyHidden={(c) => verdictsFor(c).map(map.id)}
        onVisibility={(c, v: EntityVisibility) =>
          run("Change who sees the map", cmd.setVisibility(at, c, v))
        }
        onMapState={(c, s: MapState) =>
          run("Change whether it is found", cmd.setMapState(c, map.id, s))
        }
      />
      <Group title="Scale">
        <MapWidth map={map} onScale={(label, scale) => update(label, { scale })} />
      </Group>
      <Fold title="Zoom, water, grid and sound">
        <Group title="Zoom range">
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="Furthest out"
              value={map.zoom.min}
              onCommit={(min) =>
                min !== undefined && update("Set zoom", { zoom: { ...map.zoom, min } })
              }
            />
            <NumberField
              label="Closest in"
              value={map.zoom.max}
              onCommit={(max) =>
                max !== undefined && update("Set zoom", { zoom: { ...map.zoom, max } })
              }
            />
          </div>
        </Group>
        <MapSettings map={map} update={update} />
      </Fold>
      <Group title="On this map">
        <Hint>
          {[
            [map.pins?.length ?? 0, "pin", "pins"],
            [map.routes?.length ?? 0, "route", "routes"],
            [map.regions?.length ?? 0, "area", "areas"],
            [map.sound?.length ?? 0, "sound area", "sound areas"],
          ]
            .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
            .join(", ")}
          . The map is {map.width} by {map.height} pixels.
        </Hint>
        <Button variant="secondary" size="sm" className="w-full" onClick={actions.list}>
          <List /> List them all
        </Button>
      </Group>
      <Button variant="ghost" size="sm" className="w-full" onClick={() => actions.world(world)}>
        <Globe /> Settings of the world {set.worlds.get(world)?.world.name}
      </Button>
      <RemoveButton label="Delete map" onClick={() => actions.remove(at)} />
    </Panel>
  );
}

function PinInspector({
  set,
  notes,
  verdictsFor,
  campaign,
  actions,
  noteView,
  noteActions,
  map,
  world,
  index,
}: Props & { map: MapV2; world: string; index: number }) {
  const pin = map.pins![index];
  const note = notes.get(pin.note);
  const at = { kind: "pin", mapId: map.id, index } as const;
  const showTo = (campaign ? [campaign] : set.atlas.campaigns).filter(
    (c) => note && verdictsFor(c).pin(map.id, index) !== null,
  );
  return (
    <Panel title={note?.title ?? pin.note} onClose={() => actions.select(null)}>
      <Hint>
        {note
          ? `${typeName(note.type)}, on ${map.name}. Drag the pin to move it.`
          : `The note "${pin.note}" doesn't exist, so players never see this pin.`}
      </Hint>
      <PlaceNote
        note={note}
        view={noteView}
        actions={noteActions}
        whoSees={false}
        onWrite={() => {
          const title = pin.label ?? pin.note;
          const made = noteActions.create({ world, title, type: "place", id: pin.note });
          if (made) noteActions.edit(made.path);
        }}
      />
      {showTo.map((c) => (
        <Button
          key={c}
          variant="secondary"
          className="w-full"
          title="The pin and its note. You see first what players will get"
          onClick={() => actions.show(map.id, pin, c)}
        >
          <Eye /> <span className="truncate">Show to {campaignName(set, c)}…</span>
        </Button>
      ))}
      <TextField
        key={`${map.id}-${index}`}
        label="Name on the map"
        value={pin.label ?? ""}
        placeholder={note?.title ?? pin.note}
        onCommit={(v) => actions.run("Name pin", cmd.setPinLabel(map.id, index, v))}
      />
      {note && pin.label && pin.label !== note.title && (
        <Hint>
          The story it opens has this name too. "{note.title}" is no secret: players who may read
          the note still find it in search, lists and links.
        </Hint>
      )}
      <PinOpensMap
        set={set}
        map={map}
        index={index}
        pin={pin}
        verdictsFor={verdictsFor}
        onChange={(id) =>
          actions.run("Change the map a pin opens", cmd.setPinOpens(map.id, index, id))
        }
        onOpen={actions.open}
        onAdd={() => actions.addMap(map.id, pin)}
        planMap={actions.planMap}
        onShowMap={actions.showMap}
      />
      <WhoSees
        title="Who sees the pin"
        set={set}
        visibility={pin.visibility}
        whyHidden={(c) => verdictsFor(c).pin(map.id, index)}
        onVisibility={(c, v) => actions.run("Change who sees the pin", cmd.setVisibility(at, c, v))}
      />
      {note && <WhoSeesNote note={note} view={noteView} run={noteActions.run} />}
      <PinLook
        pin={pin}
        type={note?.type}
        leadsToMap={leadsToMap(set, notes, pin, map.id)}
        onStyle={(style) =>
          actions.run("Change how the pin looks", cmd.setPinStyle(map.id, index, style))
        }
      />
      <Fold title="Exact place">
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="From the left"
            value={pin.x}
            onCommit={(x) =>
              x !== undefined && actions.run("Move pin", cmd.movePin(map.id, index, [x, pin.y]))
            }
          />
          <NumberField
            label="From the top"
            value={pin.y}
            onCommit={(y) =>
              y !== undefined && actions.run("Move pin", cmd.movePin(map.id, index, [pin.x, y]))
            }
          />
        </div>
      </Fold>
      <RemoveButton label="Delete pin" onClick={() => actions.remove(at)} />
    </Panel>
  );
}

function RouteInspector({
  set,
  notes,
  verdictsFor,
  actions,
  noteView,
  map,
  routeId,
}: Props & { map: MapV2; routeId: string }) {
  const route = map.routes!.find((r) => r.id === routeId)!;
  const at = { kind: "route", mapId: map.id, routeId } as const;
  return (
    <Panel title={route.name} onClose={() => actions.select(null)}>
      <RouteLength
        key={`length ${routeId}`}
        points={routePoints(map, route)}
        map={map}
        speed={route.speed}
        onScale={(label, scale) => actions.run(label, cmd.updateMap(map.id, { scale }))}
      />
      <RouteFields
        key={routeId}
        fields={route}
        unit={map.scale.unitLabel}
        onChange={(patch) => actions.run("Change route", cmd.updateRoute(map.id, routeId, patch))}
      />
      <RoutePoints
        map={map}
        route={route}
        pinName={(i) => {
          const pin = map.pins![i];
          return pin.label ?? notes.get(pin.note)?.title ?? pin.note;
        }}
        edits={actions.edits.route(map.id)}
      />
      <WhoSees
        set={set}
        visibility={route.visibility}
        whyHidden={(c) => verdictsFor(c).route(map.id, routeId)}
        onVisibility={(c, v) =>
          actions.run("Change who sees the route", cmd.setVisibility(at, c, v))
        }
      />
      <RouteWords
        key={`words ${routeId}`}
        value={route.description ?? ""}
        isPublic={noteView.isPublic}
        onCommit={(description) =>
          actions.run("Write about the route", cmd.updateRoute(map.id, routeId, { description }))
        }
      />
      <CopyButton label="Copy route" onClick={() => actions.edits.copyRoute(map.id, routeId)} />
      <RemoveButton label="Delete route" onClick={() => actions.remove(at)} />
    </Panel>
  );
}

function AreaInspector({
  set,
  notes,
  verdictsFor,
  actions,
  noteView,
  noteActions,
  map,
  world,
  region,
}: Props & { map: MapV2; world: string; region: RegionV2 }) {
  const { id } = region;
  const at = { kind: "region", mapId: map.id, regionId: id } as const;
  const update = (label: string, patch: cmd.RegionPatch) =>
    actions.run(label, cmd.updateRegion(map.id, id, patch));
  const hides = set.atlas.campaigns.map(verdictsFor).filter((v) => v.hides(map.id, id));
  const clashes = [...new Set(set.atlas.campaigns.flatMap((c) => verdictsFor(c).clashes(id)))];
  const own = [...notes.values()].filter((n) => n.world === world);
  return (
    <Panel title={region.name} onClose={() => actions.select(null)}>
      <Hint>
        An area on {map.name}. Drag a corner to move it, a small dot to add one; right-click a
        corner to remove it. The handle in the middle moves the whole area.
      </Hint>
      <TextField
        key={id}
        label="Name"
        value={region.name}
        onCommit={(name) => update("Rename area", { name: name.trim() })}
      />
      {clashes.length > 0 && (
        <Problem>
          "{clashes.join('", "')}" is also the name of something shown to players who can't see this
          area, or the other way round. Nothing can be published until it has another name, or is
          linked below to the note of that name.
        </Problem>
      )}
      <SelectField
        label="Its note"
        value={region.entityId ?? ""}
        options={[
          { value: "", label: "None" },
          ...(region.entityId && !own.some((n) => n.id === region.entityId)
            ? [{ value: region.entityId, label: `${region.entityId} (missing)` }]
            : []),
          ...own.map((n) => ({ value: n.id, label: n.title })),
        ]}
        onChange={(v) => update("Change the area's note", { entityId: v || undefined })}
      />
      <PlaceNote
        note={region.entityId === undefined ? undefined : notes.get(region.entityId)}
        view={noteView}
        actions={noteActions}
        onWrite={() => {
          const seen = set.atlas.campaigns.some((c) => !verdictsFor(c).region(map.id, id));
          const made = noteActions.create(
            { world, title: region.name, type: "place" },
            { command: (entityId) => cmd.updateRegion(map.id, id, { entityId }) },
          );
          if (!made) return;
          if (seen) {
            say(`Players no longer see ${region.name}: an area is hidden until its note is shown.`);
          }
          noteActions.edit(made.path);
        }}
      />
      <WhoSees
        set={set}
        visibility={region.visibility}
        whyHidden={(c) => verdictsFor(c).region(map.id, id)}
        onVisibility={(c, v) =>
          actions.run("Change who sees the area", cmd.setVisibility(at, c, v))
        }
      />
      <InsideList set={set} notes={notes} map={map} area={region} hides={hides} />
      <Fold title="Look">
        <Field label="Colour">
          {(fieldId) => (
            <ColorInput
              id={fieldId}
              value={region.color}
              fallback={AREA_COLOR}
              onCommit={(color) => update("Colour area", { color })}
            />
          )}
        </Field>
        <RangeField
          label="Strength of the fill"
          value={region.fillOpacity ?? DEFAULT_REGION_FILL_OPACITY}
          onCommit={(fillOpacity) => update("Change the area's look", { fillOpacity })}
        />
        <RangeField
          label="Strength of the line"
          value={region.strokeOpacity ?? DEFAULT_REGION_STROKE_OPACITY}
          onCommit={(strokeOpacity) => update("Change the area's look", { strokeOpacity })}
        />
      </Fold>
      <AreaPlace
        key={`place ${id}`}
        map={map}
        points={region.points}
        onMove={(points) => update("Move area", { points })}
      />
      <CopyButton label="Copy area" onClick={() => actions.edits.copyArea(map.id, id)} />
      <RemoveButton label="Delete area" onClick={() => actions.remove(at)} />
    </Panel>
  );
}
