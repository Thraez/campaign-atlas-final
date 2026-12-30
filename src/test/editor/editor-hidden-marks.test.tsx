/** The marks and names on the editor's map, with real Leaflet. */
import L from "leaflet";
import { fireEvent, render } from "@testing-library/react";
import { MapContainer } from "react-leaflet";
import { expect, it } from "vitest";
import { MapItems, type Selection } from "@/editor/canvas/MapItems";
import {
  allMaps,
  findMap,
  setMapState,
  setVisibility,
  updateRegion,
} from "@/editor/model/commands";
import { campaignVerdicts, hiddenFromCount, type Verdicts } from "@/editor/model/verdicts";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

const notes = new Map(TEST_NOTES.map((n) => [n.id, n]));

function onMap(
  set: SourceSet,
  mapId: string,
  campaign: string | null,
  selection: Selection | null = null,
) {
  const { map } = findMap(set, mapId)!;
  const of = (c: string) => campaignVerdicts(set, TEST_NOTES, c);
  return (
    // jsdom draws SVG, but Leaflet does not think so.
    <MapContainer center={[0, 0]} zoom={0} crs={L.CRS.Simple} renderer={new L.SVG()}>
      <MapItems
        map={map}
        notes={notes}
        campaigns={set.atlas.campaigns}
        verdicts={campaign ? of(campaign) : null}
        hiddenFrom={
          campaign
            ? null
            : (why: (v: Verdicts) => string | null) =>
                hiddenFromCount(
                  set.atlas.campaigns.filter((c) => why(of(c)) !== null).length,
                  set.atlas.campaigns.length,
                )
        }
        selection={selection}
        still={false}
        sounds={false}
        onSelect={() => {}}
        onMovePin={() => {}}
        off={new Set()}
        routeEdits={{ set: () => {}, insert: () => {}, remove: () => {} }}
        onReshape={() => true}
        onReshapeSound={() => true}
      />
    </MapContainer>
  );
}

function draw(set: SourceSet, mapId: string, campaign: string | null) {
  const { container, unmount } = render(onMap(set, mapId, campaign));
  const areas = [...container.querySelectorAll("path")];
  const seen = {
    striped: areas.filter((p) => p.getAttribute("fill")?.includes("hatch")).length,
    dashed: areas.filter((p) => p.getAttribute("stroke-dasharray") === "6 5").length,
    stripedLines: container.querySelectorAll(".editor-route-hidden").length,
    ringed: container.querySelectorAll(".editor-pin-unseen").length,
    faded: container.querySelectorAll(".editor-pin-hidden").length,
  };
  unmount();
  return seen;
}

const area = { kind: "region", mapId: "quessaly-world", regionId: "saltmeadow" } as const;
const pin = { kind: "pin", mapId: "quessaly-world", index: 0 } as const;

it("an area looks hidden only when no campaign sees it; one some see has a dashed edge", () => {
  const set = runCommand(testSet(), setVisibility(area, "sandbox", "player"));
  const shown = draw(set, "quessaly-world", null);
  expect(shown.striped).toBe(0);

  const half = runCommand(set, setVisibility(area, "sandbox", "dm"));
  expect(draw(half, "quessaly-world", null)).toMatchObject({ striped: 0, dashed: 1 });
  expect(draw(half, "quessaly-world", "sandbox").striped).toBe(1);
  expect(draw(half, "quessaly-world", "main").striped).toBe(0);

  const none = runCommand(half, setVisibility(area, "main", "dm"));
  expect(draw(none, "quessaly-world", null)).toMatchObject({ striped: 1, dashed: 1 });
});

it("a route no campaign sees has stripes, and one some see has none", () => {
  const set = testSet();
  const [m] = allMaps(set).filter((x) => x.map.routes?.length);
  const at = { kind: "route", mapId: m.map.id, routeId: m.map.routes![0].id } as const;
  const marks = (s: typeof set) => draw(s, m.map.id, null).stripedLines;
  const [a, b] = (["dm", "player"] as const).map((v) =>
    runCommand(runCommand(set, setVisibility(at, "main", v)), setVisibility(at, "sandbox", v)),
  );
  expect(marks(a)).toBeGreaterThan(marks(b));
});

it("a pin has the ring only when no campaign sees it, and fades for the one that doesn't", () => {
  const half = runCommand(testSet(), setVisibility(pin, "sandbox", "dm"));
  expect(draw(half, "quessaly-world", null)).toMatchObject({ ringed: 0, faded: 0 });
  expect(draw(half, "quessaly-world", "sandbox")).toMatchObject({ ringed: 0, faded: 1 });
  const none = runCommand(half, setVisibility(pin, "main", "dm"));
  expect(draw(none, "quessaly-world", null)).toMatchObject({ ringed: 1, faded: 0 });
});

it("an area under fog looks hidden, with a campaign chosen or not", () => {
  const seen = runCommand(testSet(), setVisibility(area, "sandbox", "player"));
  const one = runCommand(seen, setMapState("sandbox", "quessaly-world", "fogged"));
  expect(draw(one, "quessaly-world", "sandbox")).toMatchObject({ striped: 1, dashed: 1 });
  expect(draw(one, "quessaly-world", "main")).toMatchObject({ striped: 0, dashed: 0 });
  expect(draw(one, "quessaly-world", null)).toMatchObject({ striped: 0, dashed: 1 });
  const both = runCommand(one, setMapState("main", "quessaly-world", "fogged"));
  expect(draw(both, "quessaly-world", null)).toMatchObject({ striped: 1, dashed: 1 });
});

it("an area inside a hidden one, and one whose note is hidden, look hidden too", () => {
  // The Murkwater is hidden from both; Sunken Bell is for players, but sits in it.
  // Heron Flats is hidden from main alone, by its own setting.
  expect(draw(testSet(), "oskmark", "main").striped).toBe(3);

  // Marra Quillon's note is hidden from main by its entry, and shown to sandbox.
  const flats = { kind: "region", mapId: "oskmark", regionId: "heron-flats" } as const;
  const linked = runCommand(
    runCommand(testSet(), setVisibility(flats, "main", "player")),
    updateRegion("oskmark", "heron-flats", { entityId: "marra-quillon" }),
  );
  expect(draw(linked, "oskmark", "main").striped).toBe(3);
  expect(draw(linked, "oskmark", null).dashed).toBe(4);
});

it("a picked pin keeps its name while the DM works in the panel", () => {
  const show = (picked: Selection | null) => onMap(testSet(), "quessaly-world", null, picked);
  const { container, rerender } = render(show(null));
  const mark = container.querySelector<HTMLElement>(".atlas-viewer-pin")!;
  const names = () => container.querySelectorAll(".leaflet-tooltip").length;
  fireEvent.focus(mark);
  expect(names()).toBe(1);
  rerender(show(pin));
  fireEvent.blur(mark);
  expect(names()).toBe(1);
  // One that isn't picked has it only while it has the focus.
  rerender(show(null));
  fireEvent.focus(mark);
  fireEvent.blur(mark);
  expect(names()).toBe(0);
});
