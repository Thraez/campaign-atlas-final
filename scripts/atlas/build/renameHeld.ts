import fs from "node:fs";

/** What Windows answers while another program, like a virus scanner, has a file in the folder open. */
const HELD = new Set(["EPERM", "EACCES", "EBUSY"]);
const wait = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** `fs.renameSync` that waits a moment, about 3 seconds in all, for a program that has the folder open. */
export function renameHeld(from: string, to: string, rename = fs.renameSync): void {
  for (let tries = 0; ; tries++) {
    try {
      return rename(from, to);
    } catch (e) {
      if (tries === 12 || !HELD.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
      wait(40 * (tries + 1));
    }
  }
}
