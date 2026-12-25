import { crc32 } from "node:zlib";

/** `png` with a tEXt chunk after its header, as an image editor writes a title or a comment. */
export function pngWithText(png: Buffer, text: string): Buffer {
  const typed = Buffer.from(`tEXtComment\0${text}`, "latin1");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(typed.length - 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  const header = 8 + 25; // the signature and IHDR
  return Buffer.concat([png.subarray(0, header), length, typed, crc, png.subarray(header)]);
}
