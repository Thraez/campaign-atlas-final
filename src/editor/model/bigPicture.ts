/**
 * What the DM is told before a very big picture is kept (R-82). It is always
 * allowed: a map may be meant for a big screen, or stay hidden.
 *
 * A phone keeps a picture in memory without compression, 4 bytes for each
 * pixel, and older ones give up somewhere past 8192 pixels on a side.
 */
import { formatMb, HOST_FILE_LIMIT_BYTES, SIZE_ERROR_BYTES } from "@/atlas/assets/assetSize";

export const BIG_SIDE = 8192;
export const BIG_PIXELS = 40_000_000;
export const BIG_BYTES = 10 * 1024 * 1024;
/** Mobile data in a place with fair reception, in bytes a second (10 Mbit). */
const PHONE_SPEED = 1_250_000;

export interface PictureSize {
  bytes: number;
  /** Absent when the file doesn't say. */
  pixels?: { width: number; height: number };
}

/** The same shape, small enough. */
function smaller({ width, height }: { width: number; height: number }): string {
  const k = Math.min(BIG_SIDE / Math.max(width, height), Math.sqrt(BIG_PIXELS / (width * height)));
  const side = (n: number) => Math.max(1, Math.floor((n * k) / 100) * 100);
  return `${side(width)} x ${side(height)} pixels`;
}

/** Why a map picture is very big, line by line; empty when it isn't. */
export function bigMapWords(name: string, { bytes, pixels }: PictureSize): string[] {
  const area = pixels ? pixels.width * pixels.height : 0;
  const many = !!pixels && (area > BIG_PIXELS || Math.max(pixels.width, pixels.height) > BIG_SIDE);
  const heavy = bytes > BIG_BYTES;
  if (!many && !heavy) return [];
  const size = [pixels && `${pixels.width} x ${pixels.height} pixels`, bytes && formatMb(bytes)];
  const seconds = Math.ceil(bytes / PHONE_SPEED / 5) * 5;
  return [
    `${name} is very big: ${size.filter(Boolean).join(", ")}.`,
    ...(heavy
      ? [`On a phone with mobile data, players wait about ${seconds} seconds for it.`]
      : []),
    ...(many
      ? [
          `It takes about ${Math.round((area * 4) / 1e6)} MB of a phone's memory. On an older phone the map can stay empty, or the page can start again.`,
        ]
      : []),
    ...(bytes > HOST_FILE_LIMIT_BYTES
      ? [
          `Players can't get it like this: Publish stops at a map picture over ${formatMb(HOST_FILE_LIMIT_BYTES)}.`,
        ]
      : many
        ? ["With fog on it the file gets bigger still, and Publish may refuse it."]
        : []),
    `You can still use it. Better for players is a copy${many ? ` of ${smaller(pixels)}` : ""} saved as WebP.`,
  ];
}

/** The same for a picture in a note. */
export function bigNotePictureWords(name: string, bytes: number): string[] {
  if (bytes <= SIZE_ERROR_BYTES) return [];
  return [
    `${name} is ${formatMb(bytes)}. Players can't get it like this: Publish stops at a picture over ${formatMb(SIZE_ERROR_BYTES)} in a note.`,
    "You can still use it in a note that stays hidden.",
  ];
}

/**
 * What to say when a file grew past the limit as it was kept, or null. One that
 * was over it before has been named before.
 */
export const grewTooBig = (file: File, kept: number): string | null =>
  file.size <= HOST_FILE_LIMIT_BYTES && kept > HOST_FILE_LIMIT_BYTES
    ? `${file.name} is ${formatMb(kept)} now that it is kept as PNG. Publish stops at a map picture over ${formatMb(HOST_FILE_LIMIT_BYTES)}: use a WebP for players.`
    : null;

/** How many pixels a PNG, JPEG or WebP says it has, from its first bytes. */
export function pixelsOf(b: DataView): { width: number; height: number } | undefined {
  const text = (at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => b.getUint8(at + i)));
  try {
    if (b.getUint32(0) === 0x89504e47) return { width: b.getUint32(16), height: b.getUint32(20) };
    if (text(0) === "RIFF" && text(8) === "WEBP") {
      const kind = text(12);
      if (kind === "VP8X") {
        const u24 = (at: number) => b.getUint16(at, true) + (b.getUint8(at + 2) << 16);
        return { width: u24(24) + 1, height: u24(27) + 1 };
      }
      if (kind === "VP8L") {
        const v = b.getUint32(21, true);
        return { width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 };
      }
      return { width: b.getUint16(26, true) & 0x3fff, height: b.getUint16(28, true) & 0x3fff };
    }
    if (b.getUint16(0) !== 0xffd8) return undefined;
    for (let at = 2; ;) {
      const mark = b.getUint8(at + 1);
      if (b.getUint8(at) !== 0xff) return undefined;
      // Padding between two parts.
      if (mark === 0xff) {
        at++;
        continue;
      }
      // The frame: SOF0 to SOF15, without the tables that sit among them.
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
        return { width: b.getUint16(at + 7), height: b.getUint16(at + 5) };
      }
      at += 2 + b.getUint16(at + 2);
    }
  } catch {
    return undefined; // It ends too soon. The upload says what is wrong with it.
  }
}

const HEAD_BYTES = 4 * 1024 * 1024;

export async function pictureSize(file: File): Promise<PictureSize> {
  try {
    const head = await file.slice(0, HEAD_BYTES).arrayBuffer();
    return { bytes: file.size, pixels: pixelsOf(new DataView(head)) };
  } catch {
    // It can't be read. The upload says so.
    return { bytes: file.size };
  }
}
