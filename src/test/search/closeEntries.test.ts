import { describe, expect, it } from "vitest";
import {
  closeEntries,
  compileQuery,
  searchEntries,
  searchMatches,
  type SearchDoc,
} from "@/atlas/search/search";
import { quickest } from "@/test/helpers/quickest";

const doc = (title: string, over: Partial<SearchDoc> = {}): SearchDoc => ({
  title,
  aliases: [],
  tags: [],
  ...over,
});

const GILDA = doc("Gilda Moth", {
  type: "npc",
  where: "Brindlecross, Oskmark",
  searchText: "keeps the crossroads inn at brindlecross.",
});
const HASKEL = doc("Haskel Thimbleby", { type: "npc", summary: "A lamplighter." });
const TOWN = doc("Brindlecross", { type: "town" });
const CAFE = doc("Café Élodie", { aliases: ["The Red Door"] });
const POOL = [HASKEL, GILDA, TOWN, CAFE];

const exact = (q: string) => searchEntries(POOL, compileQuery(q)).map((e) => e.title);
const close = (q: string, opts = {}) =>
  closeEntries(POOL, compileQuery(q), opts).map((c) => c.e.title);

describe("several words, any order, any field", () => {
  it("takes words from the kind, the place and the text together", () => {
    expect(exact("oskmark person")).toEqual(["Gilda Moth"]);
    expect(exact("inn gilda")).toEqual(["Gilda Moth"]);
    expect(exact("gilda lamplighter")).toEqual([]);
  });

  it("ranks the place itself above who lives there", () => {
    expect(exact("brindlecross")).toEqual(["Brindlecross", "Gilda Moth"]);
  });

  it("leaves out small words and punctuation, unless there is nothing else", () => {
    expect(exact("who was the lamplighter?")).toEqual(["Haskel Thimbleby"]);
    expect(exact("the")).toEqual(["Café Élodie", "Gilda Moth"]);
  });

  it("ignores accents both ways", () => {
    expect(exact("cafe elodie")).toEqual(["Café Élodie"]);
    expect(exact("gîlda")).toEqual(["Gilda Moth"]);
    expect(searchMatches(CAFE, compileQuery('"cafe elodie"'))).toBe(true);
  });
});

describe("closeEntries", () => {
  it.each([
    ["haskell thimblebee", "Haskel Thimbleby"],
    ["Thimbelby", "Haskel Thimbleby"],
    ["gilad", "Gilda Moth"],
    ["brindelcros", "Brindlecross"],
    ["thimblby", "Haskel Thimbleby"],
  ])("%s finds %s", (q, title) => {
    expect(exact(q)).toEqual([]);
    expect(close(q)[0]).toBe(title);
  });

  it("finds a word by its root, and says which word that was", () => {
    const [first] = closeEntries(POOL, compileQuery("innkeeper"));
    expect(first.e.title).toBe("Gilda Moth");
    expect(first.marks).toEqual(["inn"]);
  });

  it("settles for most of the words, unless asked for all", () => {
    expect(close("gilda dragon")).toEqual(["Gilda Moth"]);
    expect(close("gilda dragon", { all: true })).toEqual([]);
  });

  it("offers nothing for nonsense or a short slip", () => {
    expect(close("zzzznope")).toEqual([]);
    expect(close("mox")).toEqual([]);
  });

  it("stays quick in a big atlas", () => {
    const text = "the old road runs past the mill and over the hills to the sea ".repeat(15);
    // New each run: the search remembers a text it has seen.
    const atlas = () =>
      Array.from({ length: 5000 }, (_, i) => doc(`Entry ${i}`, { searchText: text }));
    const q = compileQuery("innkeeper thimblebee");
    const ms = quickest(
      2500,
      (big) => {
        searchEntries(big, q);
        closeEntries(big, q);
      },
      atlas,
    );
    expect(ms).toBeLessThan(2500);
  });
});
