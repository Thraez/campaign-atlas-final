import { expect, it, vi } from "vitest";
import { renameHeld } from "./renameHeld";

const failing = (code: string, times: number) =>
  vi.fn(() => {
    if (times-- > 0) throw Object.assign(new Error(code), { code });
  });

it("tries again while another program has the folder open", () => {
  const rename = failing("EPERM", 3);
  renameHeld("a", "b", rename);
  expect(rename).toHaveBeenCalledTimes(4);
});

it("gives up in the end, and at once for anything else", () => {
  expect(() => renameHeld("a", "b", failing("EBUSY", 99))).toThrow("EBUSY");
  const missing = failing("ENOENT", 99);
  expect(() => renameHeld("a", "b", missing)).toThrow("ENOENT");
  expect(missing).toHaveBeenCalledTimes(1);
});
