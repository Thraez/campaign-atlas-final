/** R-123: the editor's canvas is one scene, so its blended pictures and its sea are the same in every view. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { blendApi, type SeaRequest } from "@/editor/blend/api";
import { useBlend } from "@/editor/blend/useBlend";
import { blendIntoSea } from "@/editor/model/blend";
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
