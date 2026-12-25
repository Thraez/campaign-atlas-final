import { describe, it, expect } from "vitest";
import yaml from "js-yaml";
import {
  githubKeysValue,
  GithubKeysError,
  parseCharacterKeys,
  parseGithubKeys,
  serializeCharacterKeys,
} from "@/atlas/secrets/characterKeysFile";

describe("character-keys.yaml parser (eval-2026-10/36)", () => {
  it("keeps every key, scalars as the text the DM typed", () => {
    expect(
      parseCharacterKeys(
        "Aria: k1\nBob: 12345\nCara: 0123\nDag: true\nEli: 0x1F\nFen: 2024-01-01\n",
      ),
    ).toEqual({
      ok: true,
      entries: [
        { name: "Aria", key: "k1" },
        { name: "Bob", key: "12345" },
        { name: "Cara", key: "0123" },
        { name: "Dag", key: "true" },
        { name: "Eli", key: "0x1F" },
        { name: "Fen", key: "2024-01-01" },
      ],
      unsupported: [],
    });
  });

  it("names entries that have no key or a nested value instead of dropping them", () => {
    expect(parseCharacterKeys("Aria: k1\nBob:\nCara:\n  inner: x\nDag: [a, b]\nEli: ~\n")).toEqual({
      ok: true,
      entries: [{ name: "Aria", key: "k1" }],
      unsupported: ["Bob", "Cara", "Dag", "Eli"],
    });
  });

  it("an empty or comment-only file has no entries", () => {
    expect(parseCharacterKeys("")).toEqual({ ok: true, entries: [], unsupported: [] });
    expect(parseCharacterKeys("# keys go here\n")).toEqual({
      ok: true,
      entries: [],
      unsupported: [],
    });
  });

  it("a file that isn't a map, or isn't YAML, is an error that doesn't quote the keys", () => {
    const list = parseCharacterKeys("- secret-one\n- secret-two\n");
    expect(list.ok).toBe(false);
    const broken = parseCharacterKeys('Aria: k1\nBob: "secret-two\n');
    expect(broken.ok).toBe(false);
    const dup = parseCharacterKeys("Aria: secret-one\nAria: secret-two\n");
    expect(dup.ok).toBe(false);
    for (const r of [list, broken, dup]) {
      if (r.ok) continue;
      expect(r.error).not.toMatch(/secret-/);
    }
  });

  it("serializes so the build's strings-only read sees every key", () => {
    const text = serializeCharacterKeys([
      { name: "Aria", key: "k1" },
      { name: "Bob", key: "12345" },
      { name: "  ", key: "blank-name" },
      { name: " Cara ", key: "true" },
    ]);
    expect(yaml.load(text)).toEqual({ Aria: "k1", Bob: "12345", Cara: "true" });
    expect(parseCharacterKeys(text)).toEqual({
      ok: true,
      entries: [
        { name: "Aria", key: "k1" },
        { name: "Bob", key: "12345" },
        { name: "Cara", key: "true" },
      ],
      unsupported: [],
    });
  });
});

describe("the keys as one value for GitHub (R-105)", () => {
  it("reads back every world's names and keys, on one line", () => {
    const value = githubKeysValue(
      new Map([
        ["vale", [{ name: 'Ada "the Quill"', key: "0123" }]],
        [
          "tarn",
          [
            { name: "Nib", key: "a: b" },
            { name: "No key", key: "" },
          ],
        ],
        ["empty", []],
      ]),
    );
    expect(value).not.toContain("\n");
    expect(parseGithubKeys(value)).toEqual(
      new Map([
        ["vale", [{ name: 'Ada "the Quill"', key: "0123" }]],
        ["tarn", [{ name: "Nib", key: "a: b" }]],
      ]),
    );
  });

  it("nothing given is no keys", () => {
    for (const v of [undefined, "", " \n"]) expect(parseGithubKeys(v)).toEqual(new Map());
  });

  it.each([
    "sleutel-7c1e",
    '{"vale":{"Ada":"sleutel-7c1e"}',
    '["sleutel-7c1e"]',
    "null",
    '{"vale":"sleutel-7c1e"}',
    '{"vale":["sleutel-7c1e"]}',
    '{"vale":{"Ada":{"sleutel-7c1e":1}}}',
    '{"vale":{"Ada":12345}}',
    '{"vale":{"Ada":""}}',
    '{"vale":{"Ada":" sleutel-7c1e"}}',
  ])("refuses value %#, and shows no part of it", (value) => {
    let said: unknown;
    try {
      parseGithubKeys(value);
    } catch (e) {
      said = e;
    }
    expect(said).toBeInstanceOf(GithubKeysError);
    const { message, cause } = said as Error;
    expect(message).toContain("ATLAS_CHARACTER_KEYS");
    expect(message).not.toMatch(/sleutel|vale|Ada|12345/);
    expect(cause).toBeUndefined();
  });
});
