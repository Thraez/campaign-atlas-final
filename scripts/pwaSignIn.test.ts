/**
 * H-01: a campaign site's service worker must let the sign-in page appear, and
 * never store its answer. Checked on a worker workbox really writes.
 */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateSW } from "workbox-build";
import { SIGN_IN_NAVIGATION, SIGN_IN_PRECACHE, storableStatuses } from "./pwaSignIn";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pwa-sign-in-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("a campaign site's service worker", () => {
  it("asks the network for every page and keeps the stored one for when there is none", async () => {
    fs.writeFileSync(path.join(dir, "index.html"), "<html></html>");
    await generateSW({
      globDirectory: dir,
      globPatterns: ["*.html"],
      swDest: path.join(dir, "sw.js"),
      mode: "development",
      sourcemap: false,
      ...SIGN_IN_PRECACHE,
      runtimeCaching: [SIGN_IN_NAVIGATION],
    });
    const sw = fs.readFileSync(path.join(dir, "sw.js"), "utf8");
    expect(sw).toMatch(/"directoryIndex": null/);
    expect(sw).not.toMatch(/NavigationRoute/);
    expect(sw).toMatch(
      /new workbox\.NetworkOnly\(\{\s*plugins: \[new workbox\.PrecacheFallbackPlugin\(/,
    );
  });

  it("stores no answer from another site; other builds store what they did", () => {
    expect(storableStatuses(true, [0, 200, 206])).toEqual([200, 206]);
    expect(storableStatuses(false, [0, 200, 206])).toEqual([0, 200, 206]);
  });
});
