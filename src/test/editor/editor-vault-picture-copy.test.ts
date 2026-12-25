// @vitest-environment node
/**
 * Pictures a sync takes from the vault into v2 content (`v2VaultPort.ts`): an
 * invented vault, a copy of the test world. Skipped folders, undo and the
 * public-repository guard are in editor-import-routes.test.ts.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { createV2VaultPort } from "../../../scripts/atlas/v2VaultPort";
import type { ImportCheck } from "@/atlas/sync/importLine";
import { CAN_LINK_FILES, linkDir } from "@/test/helpers/links";
import { chooseFolders } from "../helpers/vaultFolders";

const REPO = process.cwd();
const IMAGES = "quessaly/_atlas/images";
const PEOPLE = "03_Entities/People";
const TRACES = /GPS|secret|Exif|EXIF|XMP |xmpmeta/;

let tmp: string;
let root: string;
let vault: string;
let art: Record<"png" | "jpg" | "webp", Buffer>;

const put = (at: string, bytes: string | Buffer) => {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, bytes);
};
const inVault = (rel: string, bytes: string | Buffer) => put(path.join(vault, rel), bytes);
const disk = (rel: string) => path.join(root, "content-next", rel);

/** Everything under `dir`: each file's bytes, each folder, and where each link leads. */
const snapshot = (dir: string) =>
  Object.fromEntries(
    fs.readdirSync(dir, { recursive: true, withFileTypes: true }).map((d) => {
      const abs = path.join(d.parentPath, d.name);
      const what = d.isSymbolicLink()
        ? `link to ${fs.readlinkSync(abs)}`
        : d.isFile()
          ? fs.readFileSync(abs).toString("base64")
          : "folder";
      return [path.relative(dir, abs), what];
    }),
  );

beforeAll(async () => {
  const traces = (format: "png" | "jpeg" | "webp") =>
    sharp({ create: { width: 12, height: 8, channels: 3, background: "#a33" } })
      .toFormat(format)
      .withExif({
        IFD0: { Copyright: "secret-owner" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "59/1 19/1 0/1" },
      })
      .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><secret-xmp/></x:xmpmeta>')
      .toBuffer();
  art = { png: await traces("png"), jpg: await traces("jpeg"), webp: await traces("webp") };
});

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-picture-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.cpSync(path.join(REPO, "content-next"), disk(""), { recursive: true });
  chooseFolders(disk(""));
  for (const f of ["atlas.config.json", "atlas.next.config.json"]) {
    const cfg = JSON.parse(fs.readFileSync(path.join(REPO, f), "utf8"));
    put(path.join(root, f), JSON.stringify({ ...cfg, hosting: "private" }));
  }
  // The live content is still v1, so the new editor works on the test world.
  put(path.join(root, "content", "world.yaml"), "world: {}\n");
  inVault(`${PEOPLE}/portrait.png`, art.png);
  inVault("10_DMNotesAndSecrets/lair.png", art.png);
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const newPort = () =>
  createV2VaultPort({ root, contentRoot: disk(""), world: "quessaly", notes: [] });
/** Copy the picture `rawSrc` out of Pip's note, as a sync does. */
const copy = (rawSrc: string, entityId = "pip", port = newPort(), vaultRoot = vault) =>
  port.copyVaultImage({
    vaultRoot,
    candidateFolders: ["03_Entities"],
    noteRelPath: `${PEOPLE}/Pip.md`,
    rawSrc,
    entityId,
    index: 0,
  });

describe("a sync with pictures, through the routes", () => {
  it("stores them without metadata, overwrites nothing and never changes the vault", async () => {
    inVault(`${PEOPLE}/photo.jpg`, art.jpg);
    inVault(`${PEOPLE}/sketch.webp`, art.webp);
    inVault(
      `${PEOPLE}/Pip.md`,
      "---\ntitle: Pip\ntags: [npc]\n---\n![[portrait.png]] ![[photo.jpg]] ![[sketch.webp]]\n",
    );
    for (const b of Object.values(art)) expect(b.toString("latin1")).toMatch(TRACES);
    put(disk(`${IMAGES}/pip-1.webp`), "someone else's picture");
    const [vaultBefore, before] = [snapshot(vault), snapshot(disk(""))];

    const router = createDevRouter(EDITOR_V2_ROUTES, root);
    const server = http.createServer((req, res) => router(req, res, () => res.end()));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = async (p: string, body: unknown) => {
      const init = { method: "POST", headers: { Origin: origin }, body: JSON.stringify(body) };
      const r = await fetch(origin + p, init);
      expect(r.status, p).toBe(200);
      return r.json();
    };
    try {
      const req = { world: "quessaly", vault: { root: vault, folders: [], ignore: [] } };
      const { lines }: ImportCheck = await post(P.importCheck, req);
      const picks = lines.map(({ key, stamp }) => ({ key, stamp }));
      expect(picks).toHaveLength(1);
      const done = await post(P.import, { ...req, picks });
      expect(done).toMatchObject({ created: 1, skippedImages: 0 });

      const after = snapshot(disk(""));
      const added = Object.keys(after).filter((f) => !(f in before));
      const names = ["pip-1-2.webp", "pip-2.webp", "pip-3.webp"];
      expect(added.filter((f) => f.endsWith(".webp")).sort()).toEqual(
        names.map((n) => path.normalize(`${IMAGES}/${n}`)),
      );
      for (const n of names) {
        const bytes = fs.readFileSync(disk(`${IMAGES}/${n}`));
        expect(bytes.toString("latin1"), n).not.toMatch(TRACES);
        const meta = await sharp(bytes).metadata();
        expect(meta, n).toMatchObject({ format: "webp", width: 12, height: 8 });
        expect([meta.exif, meta.xmp, meta.iptc], n).toEqual([undefined, undefined, undefined]);
      }
      // Whatever was there is as it was.
      expect(after).toMatchObject(before);

      await post(P.importUndo, { id: done.run.id, undo: true });
      await post(P.importUndo, { id: done.run.id, undo: false });
      expect(snapshot(vault)).toEqual(vaultBefore);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe("the name a picture gets", () => {
  it("stays a plain file in the world's picture folder, whatever the note's id is", async () => {
    const odd = [
      "../../../../escaped/x",
      "..\\..\\x",
      "C:/x",
      "/etc/x",
      "_atlas/../x.md",
      "",
      "..",
    ];
    for (const id of odd) {
      const port = newPort();
      const r = await copy("portrait.png", id, port);
      expect(r, id).toEqual({ ok: true, target: expect.stringMatching(/^[a-z0-9-]+-1\.webp$/) });
      expect([...port.staged.images.keys()], id).toEqual([
        `${IMAGES}/${(r as { target: string }).target}`,
      ]);
    }
  });

  it("is never one that is taken, on disk or by the same sync; the same picture is reused", async () => {
    const port = newPort();
    put(disk(`${IMAGES}/pip-1.webp`), "someone else's picture");
    expect(await copy("portrait.png", "pip", port)).toEqual({ ok: true, target: "pip-1-2.webp" });
    expect(await copy("portrait.png", "Pip", port)).toEqual({ ok: true, target: "pip-1-2.webp" });
    inVault(`${PEOPLE}/portrait.png`, await sharp(art.png).negate().png().toBuffer());
    expect(await copy("portrait.png", "pip", port)).toEqual({ ok: true, target: "pip-1-3.webp" });
    const staged = [...port.staged.images];
    expect(staged.map(([p]) => p)).toEqual([`${IMAGES}/pip-1-2.webp`, `${IMAGES}/pip-1-3.webp`]);

    // Once on disk, the same picture is not written again.
    for (const [rel, bytes] of staged) put(disk(rel), bytes);
    const later = newPort();
    expect(await copy("portrait.png", "pip", later)).toEqual({ ok: true, target: "pip-1-3.webp" });
    expect(later.staged.images.size).toBe(0);
  });
});

describe("no way out of the vault or the DM's folders", () => {
  const taken = async (src: string, port = newPort()) => {
    const r = await copy(src, "pip", port);
    expect(port.staged.images.size, src).toBe(0);
    return r;
  };

  it("refuses a picture through `..` or a full path", async () => {
    put(path.join(tmp, "outside.png"), art.png);
    for (const src of ["../../../outside.png", "../../10_DMNotesAndSecrets/lair.png"]) {
      expect(await taken(src)).toEqual({ ok: false, reason: "not-found" });
    }
    const full = path.join(tmp, "outside.png").split(path.sep).join("/");
    expect(await taken(full)).toEqual({ ok: false, reason: "not-found" });
  });

  it("refuses a picture through a linked folder", async () => {
    put(path.join(tmp, "outside", "stolen.png"), art.png);
    linkDir(path.join(tmp, "outside"), path.join(vault, PEOPLE, "out"));
    linkDir(path.join(vault, "10_DMNotesAndSecrets"), path.join(vault, PEOPLE, "dm"));
    for (const src of ["out/stolen.png", "stolen.png", "dm/lair.png"]) {
      expect((await taken(src)).ok, src).toBe(false);
    }
  });

  it("refuses a folder that became a link after the vault was listed", async () => {
    inVault(`${PEOPLE}/pics/lair.png`, art.png);
    const port = newPort();
    expect((await copy("portrait.png", "first", port)).ok).toBe(true); // Lists the vault.
    port.staged.images.clear();
    fs.rmSync(path.join(vault, PEOPLE, "pics"), { recursive: true });
    linkDir(path.join(vault, "10_DMNotesAndSecrets"), path.join(vault, PEOPLE, "pics"));
    expect(await taken("pics/lair.png", port)).toEqual({ ok: false, reason: "not-found" });
  });

  it.runIf(CAN_LINK_FILES)("refuses a picture that is itself a link", async () => {
    put(path.join(tmp, "stolen.png"), art.png);
    fs.symlinkSync(path.join(tmp, "stolen.png"), path.join(vault, PEOPLE, "stolen.png"));
    expect((await taken("stolen.png")).ok).toBe(false);
  });

  it("still copies when the vault's own folder is reached through a link", async () => {
    linkDir(vault, path.join(tmp, "linked"));
    const r = await copy("portrait.png", "pip", newPort(), path.join(tmp, "linked"));
    expect(r).toEqual({ ok: true, target: "pip-1.webp" });
  });

  it("refuses a picture folder in the atlas that is a link", () => {
    fs.rmSync(disk(IMAGES), { recursive: true });
    fs.mkdirSync(path.join(tmp, "elsewhere"));
    linkDir(path.join(tmp, "elsewhere"), disk(IMAGES));
    expect(newPort).toThrow(/leads through a link/);
  });
});
