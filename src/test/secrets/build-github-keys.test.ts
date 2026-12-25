// @vitest-environment node
/**
 * R-105: a build with no keys file takes the players' keys from
 * `ATLAS_CHARACTER_KEYS`, as GitHub gives them. The file on disk wins, nothing
 * given builds as before, and a value that can't be read stops the build. No
 * key and no hidden text is in the output or in what the build says.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHARACTER_KEYS_VARIABLE,
  characterKeysPath,
  githubKeysValue,
} from "@/atlas/secrets/characterKeysFile";
import { decryptSecret, type SecretBlob } from "@/atlas/secrets/secretCrypto";
import { run as checkPlayerSecrets } from "../../../scripts/check-player-secrets";
import { runBuildCli } from "../helpers/buildInProcess";
import { captured } from "../helpers/inProcess";

const KEY = "invented-key-ada-91b2";
const DISK_KEY = "invented-disk-key-44d0";
const OTHER_KEY = "invented-other-key-5e";
const HIDDEN = "The ferryman was paid twice to lose the letter.";
const OTHER_WORLD = "invented-world-name";

let root: string;
const at = (...p: string[]) => path.join(root, ...p);
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), text);
};
const give = (key: string) =>
  vi.stubEnv(
    CHARACTER_KEYS_VARIABLE,
    githubKeysValue(
      new Map([
        ["test-world", [{ name: "Ada", key }]],
        [OTHER_WORLD, [{ name: "Ada", key: OTHER_KEY }]],
      ]),
    ),
  );
const putKeysFile = (text: string) =>
  put(path.relative(root, characterKeysPath(at("content"), "test-world")), text);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "build-github-keys-"));
  put(
    "atlas.config.json",
    JSON.stringify({
      contentRoot: "content",
      outputDir: at("out"),
      defaultWorld: "test-world",
      include: ["**/*.md"],
      exclude: ["**/_dm/**"],
    }),
  );
  put(
    "content/test-world/_atlas/world.yaml",
    "schemaVersion: 1\nmaps:\n  - { id: m, name: M, width: 100, height: 50, oceanColor: '#18313f', wrapX: false, layers: [] }\n",
  );
  put(
    "content/test-world/corven.md",
    `---\natlas:\n  publish: true\n  visibility: player\n  secrets:\n    - { id: for-ada, for: Ada, reveal: "${HIDDEN}" }\n---\nLedgers. {{secret:for-ada}}\n`,
  );
  vi.stubEnv(CHARACTER_KEYS_VARIABLE, undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

async function build() {
  const r = await runBuildCli(
    ["--player", "--config", at("atlas.config.json"), "--out", at("out")],
    root,
  );
  const files = fs.existsSync(at("out"))
    ? (fs.readdirSync(at("out"), { recursive: true }) as string[])
        .map((f) => at("out", f))
        .filter((f) => fs.statSync(f).isFile())
    : [];
  const said = `${r.stdout}\n${r.stderr}`;
  const text = files.map((f) => fs.readFileSync(f, "utf8")).join("\n");
  for (const s of [KEY, DISK_KEY, OTHER_KEY, HIDDEN, OTHER_WORLD]) {
    expect(text.includes(s), `output: ${s}`).toBe(false);
    expect(said.includes(s), `log: ${s}`).toBe(false);
  }
  const atlas = files.find((f) => path.basename(f) === "atlas.json");
  const { entities } = (atlas ? JSON.parse(fs.readFileSync(atlas, "utf8")) : { entities: [] }) as {
    entities: { secrets?: SecretBlob[] }[];
  };
  return { status: r.status, said, secrets: entities.flatMap((e) => e.secrets ?? []), files };
}

const scan = () =>
  captured(() => checkPlayerSecrets({ dir: at("out"), config: at("atlas.config.json") }));

describe("player keys from GitHub (R-105)", () => {
  it("lock the secret, and only the right key opens it", async () => {
    give(KEY);
    const { status, said, secrets } = await build();
    expect(status, said).toBe(0);
    expect(secrets).toHaveLength(1);
    expect(await decryptSecret(secrets[0], KEY)).toBe(HIDDEN);
    expect(await decryptSecret(secrets[0], OTHER_KEY)).toBeNull();
    expect(await scan()).toMatchObject({ result: 0 });
  });

  it("don't count for a world with its own file, even one without that name", async () => {
    give(KEY);
    putKeysFile(`Ada: ${DISK_KEY}\n`);
    const { secrets } = await build();
    expect(await decryptSecret(secrets[0], DISK_KEY)).toBe(HIDDEN);
    expect(await decryptSecret(secrets[0], KEY)).toBeNull();
    putKeysFile("Bob: invented-key-bob\n");
    expect((await build()).secrets).toEqual([]);
  });

  it.each([undefined, "", "  \n"])("given as %j: the secret is left out, as before", async (v) => {
    vi.stubEnv(CHARACTER_KEYS_VARIABLE, v);
    const { status, said, secrets } = await build();
    expect(status, said).toBe(0);
    expect(secrets).toEqual([]);
    expect(said).toContain('no character key for "Ada"');
  });

  it("that can't be read stop the build and the scan, which quote nothing", async () => {
    vi.stubEnv(CHARACTER_KEYS_VARIABLE, `{"${OTHER_WORLD}":{"Ada":"${KEY}"`);
    const { status, said, files } = await build();
    expect(status).not.toBe(0);
    expect(said).toContain(CHARACTER_KEYS_VARIABLE);
    expect(files).toEqual([]);
    put("out/atlas.json", '{"entities":[]}');
    const { result, err } = await scan();
    expect(result).toBe(13);
    expect(err.join("\n")).toContain(CHARACTER_KEYS_VARIABLE);
    expect(err.join("\n")).not.toContain(KEY);
  });

  it("are looked for in the output, as is the hidden text", async () => {
    give(KEY);
    await build();
    for (const leak of [KEY, OTHER_KEY, HIDDEN]) {
      put("out/search-index.json", JSON.stringify([{ id: "corven", summary: `So: ${leak}` }]));
      const { result, err } = await scan();
      expect(result).toBe(13);
      expect(err.join("\n")).toMatch(/hidden text in the clear/);
      expect(err.join("\n")).not.toContain(leak);
    }
  });
});
