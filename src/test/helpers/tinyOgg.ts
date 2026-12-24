/**
 * A real Opus sound file of a few bytes. `seed` makes its sound its own;
 * `title` is a tag, as a sound editor writes one. Without a title it is what
 * the player build ships: no tag has anything in it.
 */
import { stripAudioMetadata } from "../../../scripts/atlas/audioMetadata";

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

/** One page holding one packet, without its checksum (stripping writes the one of the tags' page). */
function page(packet: Buffer, flags: number, n: number): Buffer {
  const sizes = [...Array<number>(Math.floor(packet.length / 255)).fill(255), packet.length % 255];
  const head = Buffer.alloc(27);
  head.write("OggS", "latin1");
  head[5] = flags;
  head.writeUInt32LE(7, 14);
  head.writeUInt32LE(n, 18);
  head[26] = sizes.length;
  return Buffer.concat([head, Buffer.from(sizes), packet]);
}

export function tinyOgg(seed: string, title?: string): Buffer {
  const vendor = Buffer.from("test");
  const tags = title === undefined ? [] : [Buffer.from(`title=${title}`)];
  const file = Buffer.concat([
    page(Buffer.concat([Buffer.from("OpusHead"), Buffer.from([1, 1, 0, 0]), u32(48000), Buffer.alloc(3)]), 2, 0), // prettier-ignore
    page(
      Buffer.concat([
        ...[Buffer.from("OpusTags"), u32(vendor.length), vendor, u32(tags.length)],
        ...tags.flatMap((t) => [u32(t.length), t]),
      ]),
      0,
      1,
    ),
    page(Buffer.concat([Buffer.from([0xf8]), Buffer.from(seed)]), 4, 2),
  ]);
  if (title !== undefined) return file;
  const clean = stripAudioMetadata(file);
  if (!clean.ok) throw new Error(clean.reason);
  return clean.bytes;
}
