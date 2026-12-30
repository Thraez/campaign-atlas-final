import { describe, expect, it } from "vitest";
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

  it("leaves web addresses and an ocean without a sound as they are", () => {
    const web = { ocean: { sound: { world: "isle", bed: { src: "https://example.test/a.ogg" } } } };
    expect(JSON.parse(serveDmMapFiles(JSON.stringify(web)))).toEqual(web);
    expect(serveDmMapFiles('{"ocean":{"width":1}}')).toBe('{"ocean":{"width":1}}');
  });
});
