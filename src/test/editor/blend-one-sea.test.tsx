/** R-123: the editor's canvas is one scene, so its blended pictures and its sea are the same in every view. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { blendApi, type SeaRequest } from "@/editor/blend/api";
import { useBlend } from "@/editor/blend/useBlend";
import { blendIntoSea, fadeIntoMap } from "@/editor/model/blend";
import { runCommand, testSet } from "../helpers/editorSet";

const MAP = "quessaly-world";
const SEA = { color: "#102030" };

afterEach(() => vi.restoreAllMocks());

it("going into a map asks for no other sea, and keeps the blended picture round it", async () => {
  URL.createObjectURL = () => "blob:blended";
  URL.revokeObjectURL = () => {};
  Image.prototype.decode = async () => {};
  const asked: SeaRequest[] = [];
  vi.spyOn(blendApi, "picture").mockResolvedValue(new Blob());
  vi.spyOn(blendApi, "sea").mockImplementation(async (r) => (asked.push(r), SEA));
  const set = runCommand(testSet(), blendIntoSea(MAP, "base", true));
  const layers = [{ id: "base", src: "own.png" }] as never;

  const { result, rerender, unmount } = renderHook(
    ({ viewId }: { viewId: string | null }) =>
      useBlend({ set, viewId, hidden: () => false, plain: null }),
    { initialProps: { viewId: null as string | null } },
  );
  const shows = () => {
    const { tree } = result.current;
    expect(tree.seaOf(null)).toEqual(SEA);
    expect(tree.layers(MAP, layers)[0]).toMatchObject({ src: "blob:blended", blended: true });
  };
  await waitFor(shows);
  expect(asked).toHaveLength(1);
  expect(asked[0].onOcean.map((p) => p.map)).toEqual([MAP]);
  // Into the map, and on into one inside it, which has no sea at all.
  for (const viewId of [MAP, "oskmark"]) {
    rerender({ viewId });
    await act(async () => {});
    shows();
  }
  expect(asked).toHaveLength(1);
  unmount();
});

it("a picture that fades into land asks with its map, and never gives the sea a colour (R-125)", async () => {
  const pictures = vi.spyOn(blendApi, "picture").mockResolvedValue(new Blob());
  const sea = vi.spyOn(blendApi, "sea").mockResolvedValue(SEA);
  const land = runCommand(testSet(), fadeIntoMap(MAP, "base", true));
  const at = { viewId: null, hidden: () => false, plain: null };
  const { rerender, unmount } = renderHook(({ set }) => useBlend({ set, ...at }), { initialProps: { set: land } }); // prettier-ignore
  await waitFor(() => expect(pictures).toHaveBeenCalled());
  const { width, height, layers } = land.worlds.get("quessaly")!.maps.find((m) => m.id === MAP)!;
  expect(pictures.mock.calls[0][4]).toMatchObject({
    layer: "base",
    map: { id: MAP, width, height, layers: layers.map(({ id, x, y }) => ({ id, x, y })) },
  });
  await act(async () => {});
  expect(sea).not.toHaveBeenCalled();
  // Next to one that does blend into the sea.
  rerender({ set: runCommand(land, blendIntoSea("skerrow-isles", "base", true)) });
  await waitFor(() => expect(sea).toHaveBeenCalled());
  expect(sea.mock.calls[0][0].maps.map((m) => m.id)).toEqual(["skerrow-isles"]);
  unmount();
});
