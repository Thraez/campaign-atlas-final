/** The marks for "hidden from players" on the editor's map, with real Leaflet. */
import L from "leaflet";
import { render } from "@testing-library/react";
import { MapContainer } from "react-leaflet";
import { expect, it } from "vitest";
import { MapItems } from "@/editor/canvas/MapItems";
import { findMap, setVisibility } from "@/editor/model/commands";
import { campaignVerdicts, type Verdicts } from "@/editor/model/verdicts";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

const notes = new Map(TEST_NOTES.map((n) => [n.id, n]));

function draw(set: SourceSet, mapId: string, campaign: string | null) {
  const { map } = findMap(set, mapId)!;
  const of = (c: string) => campaignVerdicts(set, TEST_NOTES, c);
  const { container, unmount } = render(
    // jsdom draws SVG, but Leaflet does not think so.
    <MapContainer center={[0, 0]} zoom={0} crs={L.CRS.Simple} renderer={new L.SVG()}>
      <MapItems
        map={map}
        notes={notes}
        campaigns={set.atlas.campaigns}
        verdicts={campaign ? of(campaign) : null}
        unseen={
          campaign
            ? null
            : (why: (v: Verdicts) => string | null) =>
                set.atlas.campaigns.every((c) => why(of(c)) !== null)
        }
        selection={null}
        still={false}
        sounds={false}
        onSelect={() => {}}
        onMovePin={() => {}}
        onMoveWaypoint={() => {}}
        onReshape={() => true}
        onReshapeSound={() => true}
      />
    </MapContainer>,
  );
  const areas = [...container.querySelectorAll("path")];
  const seen = {
    striped: areas.filter((p) => p.getAttribute("fill")?.includes("hatch")).length,
    dashed: areas.filter((p) => p.getAttribute("stroke-dasharray") === "6 5").length,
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

it("a pin has the ring only when no campaign sees it, and fades for the one that doesn't", () => {
  const half = runCommand(testSet(), setVisibility(pin, "sandbox", "dm"));
  expect(draw(half, "quessaly-world", null)).toMatchObject({ ringed: 0, faded: 0 });
  expect(draw(half, "quessaly-world", "sandbox")).toMatchObject({ ringed: 0, faded: 1 });
  const none = runCommand(half, setVisibility(pin, "main", "dm"));
  expect(draw(none, "quessaly-world", null)).toMatchObject({ ringed: 1, faded: 0 });
});
