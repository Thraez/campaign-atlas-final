import { describe, expect, it } from "vitest";
import { DEV_EDITOR_V2_PATHS } from "./devRoutes";
import { serveDmMapFiles } from "./dmMapFiles";

describe("serveDmMapFiles", () => {
  const audio = (path: string) =>
    expect.stringMatching(new RegExp(`^/__atlas/\\S*\\?path=${encodeURIComponent(path)}$`));

  it("points each map's sounds at its world, and the ocean's at its own (R-123)", () => {
    const atlas = {
      maps: [{ worldId: "vale", soundscape: { areas: [{ bed: { src: "audio/mill.ogg" } }] } }],
      ocean: { sound: { world: "isle", bed: { src: "audio/sea.ogg", srcFallback: "audio/sea.m4a" } } }, // prettier-ignore
    };
    const out = JSON.parse(serveDmMapFiles(JSON.stringify(atlas)));
    expect(out.maps[0].soundscape.areas[0].bed.src).toEqual(audio("vale/_atlas/audio/mill.ogg"));
    expect(out.ocean.sound.bed).toEqual({
      src: audio("isle/_atlas/audio/sea.ogg"),
      srcFallback: audio("isle/_atlas/audio/sea.m4a"),
    });
  });

  it("asks for a picture that fades into the land blended, with no edge of its own (R-129)", () => {
    const layers = [
      { id: "base", src: "images/town.png", blended: true, softEdge: { x: [0, 1], y: [0, 1] } },
      { id: "inn", src: "images/inn.png" },
    ];
    const atlas = { maps: [{ id: "town", worldId: "vale", layers }] };
    const [town, inn] = JSON.parse(serveDmMapFiles(JSON.stringify(atlas))).maps[0].layers;
    const { pathname, searchParams } = new URL(town.src, "http://x");
    expect(pathname).toBe(DEV_EDITOR_V2_PATHS.blendedImage);
    expect(Object.fromEntries(searchParams)).toEqual({
      ...{ world: "vale", map: "town", layer: "base" },
      path: "vale/_atlas/images/town.png",
    });
    expect(town).not.toHaveProperty("softEdge");
    expect(inn.src).toEqual(audio("vale/_atlas/images/inn.png"));
  });

  it("leaves web addresses and an ocean without a sound as they are", () => {
    const web = { ocean: { sound: { world: "isle", bed: { src: "https://example.test/a.ogg" } } } };
    expect(JSON.parse(serveDmMapFiles(JSON.stringify(web)))).toEqual(web);
    expect(serveDmMapFiles('{"ocean":{"width":1}}')).toBe('{"ocean":{"width":1}}');
  });
});
