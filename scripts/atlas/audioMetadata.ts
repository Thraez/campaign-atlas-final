/**
 * Takes the tags (title, artist, comment, cover) out of a sound file without
 * decoding it: `stripImageMetadata` for sound. Players get the file's bytes,
 * and a tag can say what its name no longer does. Anything not understood is
 * refused, never passed on: a type nobody can read here, more than one kind of
 * stream, bytes where none belong.
 *
 * Ogg and M4A tags are blanked in place, so no page or sample moves. Stripping
 * a stripped file changes nothing, which is how the scans check one.
 */
export type StripAudioResult = { ok: true; bytes: Buffer } | { ok: false; reason: string };

const refuse = (reason: string): StripAudioResult => ({ ok: false, reason });
const ascii = (b: Buffer, at: number, n: number) => b.toString("latin1", at, at + n);

export function stripAudioMetadata(bytes: Buffer): StripAudioResult {
  if (ascii(bytes, 0, 4) === "OggS") return stripOgg(bytes);
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return stripWav(bytes);
  if (ascii(bytes, 4, 4) === "ftyp") return stripMp4(bytes);
  return stripFrames(bytes);
}

// ---- Ogg (Vorbis, Opus) ----

/** Each codec's first packet, and what its second packet, the comments, begins with. */
const OGG_CODECS = [
  {
    head: Buffer.from("\x01vorbis", "latin1"),
    comment: Buffer.from("\x03vorbis", "latin1"),
    end: 1,
  },
  { head: Buffer.from("OpusHead"), comment: Buffer.from("OpusTags"), end: 0 },
];

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});

function oggCrc(page: Buffer): number {
  let r = 0;
  for (const b of page) r = ((r << 8) ^ CRC[(r >>> 24) ^ b]) >>> 0;
  return r;
}

function stripOgg(input: Buffer): StripAudioResult {
  const out = Buffer.from(input);
  /** Per stream: its codec, and where the bytes of its second packet are while that is being read. */
  const streams = new Map<
    number,
    { codec: (typeof OGG_CODECS)[number]; packet: number; at: number[]; pages: Buffer[] }
  >();
  let i = 0;
  while (i < out.length) {
    if (ascii(out, i, 4) !== "OggS" || i + 27 > out.length)
      return refuse("it isn't a whole Ogg file");
    const count = out[i + 26];
    const table = out.subarray(i + 27, i + 27 + count);
    const start = i + 27 + count;
    const end = start + table.reduce((a, b) => a + b, 0);
    if (table.length < count || end > out.length) return refuse("it isn't a whole Ogg file");
    const page = out.subarray(i, end);
    const serial = page.readUInt32LE(14);
    if (page[5] & 2) {
      const codec = OGG_CODECS.find((c) => out.subarray(start, end).indexOf(c.head) === 0);
      if (!codec) return refuse("only Vorbis and Opus sound can be in an Ogg file");
      streams.set(serial, { codec, packet: 0, at: [], pages: [] });
    }
    const s = streams.get(serial);
    if (!s) return refuse("it isn't a whole Ogg file");
    let at = start;
    if (s.packet === 1) s.pages.push(page);
    for (const size of table) {
      if (s.packet === 1) {
        if (s.pages.at(-1) !== page) s.pages.push(page);
        for (let k = at; k < at + size; k++) s.at.push(k);
      }
      at += size;
      if (size === 255) continue;
      if (s.packet === 1 && !blankComments(out, s.at, s.codec)) {
        return refuse("its tags can't be read");
      }
      if (s.packet < 2) s.packet += 1;
      if (s.packet === 2 && s.at.length > 0) {
        for (const p of s.pages) {
          p.writeUInt32LE(0, 22);
          p.writeUInt32LE(oggCrc(p), 22);
        }
        s.at = [];
        s.pages = [];
      }
    }
    i = end;
  }
  if ([...streams.values()].some((s) => s.packet < 2)) return refuse("it isn't a whole Ogg file");
  return { ok: true, bytes: out };
}

/** An empty list of comments of the same length: the maker's name takes the room, as spaces. */
function blankComments(out: Buffer, at: number[], codec: (typeof OGG_CODECS)[number]): boolean {
  const { comment, end } = codec;
  const room = at.length - comment.length - 8 - end;
  if (room < 0 || comment.some((b, k) => out[at[k]] !== b)) return false;
  const size = Buffer.alloc(4);
  size.writeUInt32LE(room);
  const packet = Buffer.concat([
    comment,
    size,
    Buffer.alloc(room, " "),
    Buffer.alloc(4),
    Buffer.alloc(end, 1),
  ]);
  at.forEach((k, n) => (out[k] = packet[n]));
  return true;
}

// ---- WAV ----

function stripWav(input: Buffer): StripAudioResult {
  const kept: Buffer[] = [];
  let sound = false;
  for (let i = 12; i + 8 <= input.length;) {
    const type = ascii(input, i, 4);
    const size = input.readUInt32LE(i + 4);
    if (i + 8 + size > input.length) return refuse("it isn't a whole WAV file");
    const end = i + 8 + size;
    if (type === "fmt " || type === "fact" || type === "data") {
      kept.push(input.subarray(i, end), Buffer.alloc(size % 2));
      sound ||= type === "data";
    }
    i = end + (size % 2);
  }
  if (!sound) return refuse("it isn't a whole WAV file");
  const body = Buffer.concat(kept);
  const head = Buffer.from("RIFF\0\0\0\0WAVE", "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  return { ok: true, bytes: Buffer.concat([head, body]) };
}

// ---- M4A ----

/** Boxes with boxes in them, on the way to a track's settings. */
const MP4_PARENTS = new Set([
  "moov",
  "trak",
  "mdia",
  "minf",
  "dinf",
  "stbl",
  "edts",
  "mvex",
  "moof",
  "traf",
]);
/** What a player needs. Every other box is blanked, `udta` and `meta` (the tags) among them. */
const MP4_KEPT = new Set([
  ...[
    "ftyp",
    "mdat",
    "mvhd",
    "tkhd",
    "elst",
    "mdhd",
    "hdlr",
    "smhd",
    "dref",
    "stsd",
    "stts",
    "stsc",
  ],
  ...[
    "stsz",
    "stz2",
    "stco",
    "co64",
    "stss",
    "ctts",
    "sgpd",
    "sbgp",
    "mehd",
    "trex",
    "mfhd",
    "tfhd",
  ],
  ...["tfdt", "trun", "sidx", "styp"],
]);

function stripMp4(input: Buffer): StripAudioResult {
  const out = Buffer.from(input);
  let sound = false;
  let other = false;
  const walk = (from: number, to: number): boolean => {
    let i = from;
    while (i < to) {
      if (i + 8 > to) return false;
      const type = ascii(out, i + 4, 4);
      let size = out.readUInt32BE(i);
      let head = 8;
      if (size === 1 && i + 16 <= to) {
        size = Number(out.readBigUInt64BE(i + 8));
        head = 16;
      } else if (size === 0) size = to - i;
      const end = i + size;
      if (size < head || end > to) return false;
      if (type === "mdat") sound = true;
      if (type === "hdlr") {
        if (size < head + 24) return false;
        if (ascii(out, i + head + 8, 4) !== "soun") other = true;
        out.fill(0, i + head + 24, end); // the handler's name
      }
      if (MP4_PARENTS.has(type)) {
        if (!walk(i + head, end)) return false;
      } else if (!MP4_KEPT.has(type)) {
        out.write("free", i + 4, "latin1");
        out.fill(0, i + head, end);
      }
      i = end;
    }
    return true;
  };
  if (!walk(0, out.length) || !sound) return refuse("it isn't a whole M4A file");
  if (other) return refuse("it holds more than sound (a picture, a video or chapter names)");
  return { ok: true, bytes: out };
}

// ---- MP3 and AAC ----

/** Frames of sound with tags before (ID3v2) and after them (ID3v1, APE, Lyrics3). */
function stripFrames(input: Buffer): StripAudioResult {
  let from = 0;
  while (ascii(input, from, 3) === "ID3" && from + 10 <= input.length) {
    const size = input.subarray(from + 6, from + 10).reduce((a, b) => (a << 7) | (b & 0x7f), 0);
    from += 10 + size + (input[from + 5] & 0x10 ? 10 : 0);
  }
  while (input[from] === 0) from++;
  const frames: Buffer[] = [];
  let i = from;
  for (let size = frameSize(input, i); size > 0; size = frameSize(input, i)) {
    if (i + size > input.length) break;
    frames.push(input.subarray(i, i + size));
    i += size;
  }
  // Two frames in a row: one could be chance.
  if (frames.length < 2) {
    return refuse("it isn't an Ogg (Vorbis or Opus), MP3, AAC, M4A or WAV sound file");
  }
  const rest = ascii(input, i, input.length - i);
  // Past the last frame there may be tags, zeros or a frame cut short.
  if (/^\0*(?:$|TAG|APETAGEX|LYRICSBEGIN|ID3)/.test(rest) || frameSize(input, i) > 0) {
    return { ok: true, bytes: Buffer.concat(frames) };
  }
  return refuse("it has other data between or after its sound");
}

const MP3_KBPS = {
  v1l1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  v1l2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  v1l3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2l1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  v2l2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

/** The length of the MP3 or AAC (ADTS) frame at `i`; 0 when none starts there. */
function frameSize(b: Buffer, i: number): number {
  if (i + 7 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return 0;
  const version = (b[i + 1] >> 3) & 3; // 3: MPEG 1, 2: MPEG 2, 0: MPEG 2.5
  const layer = 4 - ((b[i + 1] >> 1) & 3);
  if (layer === 4) {
    if ((b[i + 1] & 0xf0) !== 0xf0) return 0;
    const size = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5);
    return size > 7 ? size : 0;
  }
  const rate = [44100, 48000, 32000][(b[i + 2] >> 2) & 3];
  const table =
    version === 3
      ? [MP3_KBPS.v1l1, MP3_KBPS.v1l2, MP3_KBPS.v1l3][layer - 1]
      : layer === 1
        ? MP3_KBPS.v2l1
        : MP3_KBPS.v2l2;
  const kbps = table[b[i + 2] >> 4];
  if (version === 1 || !rate || !kbps) return 0;
  const hz = rate / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const pad = (b[i + 2] >> 1) & 1;
  if (layer === 1) return (Math.floor((12000 * kbps) / hz) + pad) * 4;
  return Math.floor(((layer === 3 && version !== 3 ? 72000 : 144000) * kbps) / hz) + pad;
}
