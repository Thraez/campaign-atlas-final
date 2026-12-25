// @vitest-environment node
/** R-85: a sound file ships without its tags, and what can't be read doesn't ship. */
import { describe, expect, it } from "vitest";
import { stripAudioMetadata } from "../../scripts/atlas/audioMetadata";
import { tinyOgg } from "./helpers/tinyOgg";

const SECRET = "The Drowned King";
const u32be = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const box = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32be(body.length + 8), Buffer.from(type), body]);
};
const hdlr = (kind: string) =>
  box("hdlr", Buffer.alloc(8), Buffer.from(kind), Buffer.alloc(12), Buffer.from(`${SECRET}\0`));
const m4a = (kind = "soun") =>
  Buffer.concat([
    box("ftyp", Buffer.from("M4A \0\0\0\0")),
    box(
      "moov",
      box("trak", box("mdia", hdlr(kind))),
      box("udta", box("meta", Buffer.from(SECRET))),
    ),
    box("free", Buffer.from(SECRET)),
    box("mdat", Buffer.from("sound itself")),
  ]);
const chunk = (type: string, body: string) => {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from(type), size, Buffer.from(body), Buffer.alloc(body.length % 2)]);
};
const wav = () => {
  const body = Buffer.concat([
    Buffer.from("WAVE"),
    chunk("fmt ", "sixteen bytes ok"),
    chunk("LIST", `INFOINAM${SECRET}!`),
    chunk("data", "sound itself"),
    chunk("id3 ", SECRET),
  ]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from("RIFF"), size, body]);
};
/** MPEG 1 layer 3, 128 kbps, 44.1 kHz: 417 bytes a frame. */
const mp3Frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(413, 7)]);
const id3 = Buffer.concat([Buffer.from("ID3\x04\0\0\0\0\0"), Buffer.from([SECRET.length]), Buffer.from(SECRET)]); // prettier-ignore
const mp3 = () =>
  Buffer.concat([id3, mp3Frame, mp3Frame, Buffer.from(`TAG${SECRET}`.padEnd(128, "\0"))]);

describe("stripAudioMetadata", () => {
  it.each([
    ["Ogg", tinyOgg("sound itself", SECRET), "sound itself"],
    [
      "Ogg with a tag longer than a page segment",
      tinyOgg("sound itself", SECRET.repeat(40)),
      "sound itself",
    ],
    ["M4A", m4a(), "sound itself"],
    ["WAV", wav(), "sound itself"],
    ["MP3", mp3(), mp3Frame.toString("latin1")],
  ])("%s: no tag, the sound as it was, and nothing left to strip", (_, file, sound) => {
    expect(file.includes(SECRET)).toBe(true);
    const r = stripAudioMetadata(file);
    if (!r.ok) throw new Error(r.reason);
    expect(r.bytes.includes(SECRET)).toBe(false);
    expect(r.bytes.toString("latin1")).toContain(sound);
    expect(stripAudioMetadata(r.bytes)).toEqual(r);
  });

  it("an Ogg or M4A file keeps its length, so nothing in it moves", () => {
    for (const file of [tinyOgg("x", SECRET), m4a()]) {
      expect(stripAudioMetadata(file)).toMatchObject({ bytes: { length: file.length } });
    }
  });

  it.each([
    ["words", Buffer.from("not a sound")],
    ["nothing", Buffer.alloc(0)],
    ["an Ogg file cut short", tinyOgg("sound itself", SECRET).subarray(0, 100)],
    ["an Ogg file with bytes after it", Buffer.concat([tinyOgg("x"), Buffer.from(SECRET)])],
    ["an M4A file with a second track of text", m4a("text")],
    ["a FLAC file", Buffer.from(`fLaC\0\0\0\x22${SECRET}`)],
  ])("refuses %s", (_, file) => {
    expect(stripAudioMetadata(file).ok).toBe(false);
  });
});
