/**
 * R-72: a note's secrets in a strict v2 player build. Their hidden text ships
 * locked or not at all, and no file a campaign gets says it in the clear:
 * not the text, the search index, a summary, a backlink or the report.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { run as checkPlayerSecrets } from "../../../scripts/check-player-secrets";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { publishWarnings } from "../../../scripts/atlas/editor-publish/warnings";
import { characterKeysPath } from "@/atlas/secrets/characterKeysFile";
import { decryptSecret } from "@/atlas/secrets/secretCrypto";
import type { Entity } from "@/atlas/content/schema";
import { addSecret, changeSecret } from "@/editor/model/secrets";

const KEY = "invented-key-ada-7c1e";
const PASSWORD = "seven grey herons";
const HIDDEN = {
  ada: "Your uncle paid the ferryman to lose the letter.\n\nHe did it twice, by [[Oskmark]].",
  open: "## The turning stone\n\nThe third stone turns when it is wet.",
  nokey: "The lamplighter never reads what is written on the wall.",
  mine: "The tide table on the back is a forgery.",
};
/** Pieces of every hidden text, and what may not be read of who opens it. */
const NEVER = [
  "uncle paid", "did it twice", "turning stone", "third stone", "never reads", "forgery",
  KEY, PASSWORD, "Ada Quill", "Tam Rusk", "{{secret",
]; // prettier-ignore

let root: string;
const NOTE = "quessaly/npcs/haskel-thimbleby.md";
const disk = (rel: string) => path.join(root, "content-next", rel);
const store = (campaign: string) => path.join(root, ".atlas-campaigns", campaign);
const filesOf = (dir: string) =>
  (fs.readdirSync(dir, { recursive: true }) as string[])
    .map((f) => path.join(dir, f))
    .filter((f) => fs.statSync(f).isFile());

function withSecrets(raw: string): string {
  const add = (text: string, who: string | null, reveal: string) => {
    const { raw: next } = addSecret(text, who ? "character" : "password", null);
    const index = text.match(/\n {4}- id:/g)?.length ?? 0;
    const locked = who
      ? { who }
      : { password: PASSWORD, teaser: "Something is under the arch. %%They need the oil.%%" };
    return changeSecret(changeSecret(next, index, locked), index, { reveal });
  };
  return [
    ["Ada Quill", HIDDEN.ada],
    [null, `${HIDDEN.open}\n\n%%${HIDDEN.mine}%%`],
    ["Tam Rusk", HIDDEN.nokey],
  ].reduce((t, [who, reveal]) => add(t, who, reveal!), raw);
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-secrets-v2-"));
  fs.cpSync("content-next", path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync("atlas.next.config.json", path.join(root, "atlas.next.config.json"));
  const cfg = JSON.parse(fs.readFileSync("atlas.next.config.json", "utf8"));
  fs.writeFileSync(
    path.join(root, "atlas.config.json"),
    JSON.stringify({ ...cfg, outputDir: ".atlas-campaigns" }),
  );
  fs.writeFileSync(disk(NOTE), withSecrets(fs.readFileSync(disk(NOTE), "utf8")));
  const keys = characterKeysPath(path.join(root, "content-next"), "quessaly");
  fs.mkdirSync(path.dirname(keys), { recursive: true });
  fs.writeFileSync(keys, `Ada Quill: ${KEY}\n`);
  const quiet = (["log", "warn", "error"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  const built = await runBuild({ player: true, strict: true, campaign: "main" }, root);
  quiet.forEach((s) => s.mockRestore());
  expect(built, built.error).toMatchObject({ ok: true });
}, 120_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const shipped = () => {
  const atlas = JSON.parse(fs.readFileSync(path.join(store("main"), "atlas/atlas.json"), "utf8"));
  return (atlas.entities as Entity[]).find((e) => e.id === "haskel-thimbleby")!;
};
const scan = () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  const code = checkPlayerSecrets({
    dir: path.join(store("main"), "atlas"),
    config: path.join(root, "atlas.config.json"),
  });
  const text = said.mock.calls.flat().join("\n");
  said.mockRestore();
  return { code, text };
};

describe("a note's secrets in a player build (R-72)", () => {
  it("ship locked, open with the right key only, and one with no key doesn't ship", async () => {
    const { secrets, bodyHtml } = shipped();
    expect(secrets!.map((s) => s.lockType)).toEqual(["character", "password"]);
    const [ada, open] = secrets!;
    expect(await decryptSecret(ada, KEY)).toBe(HIDDEN.ada);
    expect(await decryptSecret(ada, PASSWORD)).toBeNull();
    expect(await decryptSecret(open, PASSWORD)).toBe(HIDDEN.open);
    expect(open.teaser).toBe("Something is under the arch.");
    expect(ada).not.toHaveProperty("teaser");
    // Their places in the text: without one, no player could type a password.
    const places = [...bodyHtml!.matchAll(/data-secret-id="([^"]+)"/g)].map((m) => m[1]);
    expect(places).toEqual(secrets!.map((s) => s.id));
  });

  it("no file of the campaign says any of it in the clear", () => {
    const files = filesOf(store("main"));
    expect(files.some((f) => f.endsWith("search-index.json"))).toBe(true);
    for (const f of files) {
      const text = fs.readFileSync(f, "utf8").toLowerCase();
      for (const s of [...NEVER, "need the oil"]) {
        expect(text.includes(s.toLowerCase()), `${path.basename(f)}: ${s}`).toBe(false);
      }
    }
    // A link in the hidden text is no backlink: that would say the secret names the place.
    const atlas = JSON.parse(fs.readFileSync(path.join(store("main"), "atlas/atlas.json"), "utf8"));
    const oskmark = (atlas.entities as Entity[]).find((e) => e.id === "oskmark")!;
    expect(JSON.stringify(oskmark.backlinks)).not.toContain("haskel-thimbleby");
  });

  it("the scan passes, and stops on hidden text or a key anywhere in the output", () => {
    expect(scan()).toEqual({ code: 0, text: "" });
    const file = path.join(store("main"), "atlas/search-index.json");
    const before = fs.readFileSync(file, "utf8");
    for (const leak of ["the third stone TURNS when it is wet", KEY]) {
      const index = JSON.parse(before);
      index[0].summary = `So: ${leak}!`;
      fs.writeFileSync(file, JSON.stringify(index));
      const { code, text } = scan();
      expect(code).toBe(13);
      // It names where the text comes from and never quotes it.
      expect(text).toMatch(/haskel-thimbleby\.md, secret|the player keys of quessaly/);
      expect(text.toLowerCase()).not.toContain(leak.toLowerCase());
    }
    fs.writeFileSync(file, before);
  });

  it("Publish says which secret is left out, before it is sent", () => {
    const found = publishWarnings(readContent(root)).filter((f) => /secret/i.test(f.message));
    expect(found).toMatchObject([
      {
        message: expect.stringMatching(
          /^This atlas is public: anyone can read the secrets in Haskel/,
        ),
      },
      // Its key is here; whether GitHub, where the site is built, has it can't be seen.
      {
        message: expect.stringMatching(/^Haskel Thimbleby has a secret for Ada Quill\. GitHub/),
      },
      {
        message: "A secret in Haskel Thimbleby is left out of the player site.",
        detail: "Tam Rusk has no player key yet, so nobody could open it.",
        target: { kind: "note", note: "haskel-thimbleby" },
      },
    ]);
    expect(JSON.stringify(found)).not.toMatch(/invented-key|grey herons/);
  });
});
