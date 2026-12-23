import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getPlayerScope, playerKey, setPlayerScope } from "@/lib/playerScope";
import { loadNote, saveNote } from "@/atlas/notes/playerNotes";
import {
  getCharacterKey,
  isUnlocked,
  markUnlocked,
  setCharacterKey,
} from "@/atlas/secrets/playerSecretsStore";
import { loadVisited, markVisited } from "@/atlas/visited/visitedPlaces";
import { useVisitedPlaces } from "@/atlas/visited/useVisitedPlaces";

beforeEach(() => {
  localStorage.clear();
  setPlayerScope(null);
});
afterEach(() => setPlayerScope(null));

describe("player-local data is kept per campaign (R-52)", () => {
  it("keeps the plain key on a v1 site and for main, the campaign v1 becomes (R-67)", () => {
    expect(playerKey("atlas-visited-v1")).toBe("atlas-visited-v1");
    expect(getPlayerScope()).toBeNull();
    saveNote("gilda", "owes us money");
    setCharacterKey("seven-gulls");
    markVisited("gilda");

    setPlayerScope("main");
    expect(loadNote("gilda")?.text).toBe("owes us money");
    expect(getCharacterKey()).toBe("seven-gulls");
    expect([...loadVisited()]).toEqual(["gilda"]);

    setPlayerScope("sandbox");
    expect(playerKey("atlas-visited-v1")).toBe("atlas-visited-v1:c=sandbox");
  });

  it("shows campaign B nothing campaign A saved, the character key included", () => {
    setPlayerScope("main");
    setCharacterKey("key-of-main");
    markUnlocked("s1");
    saveNote("gilda", "owes us money");
    markVisited("gilda");

    setPlayerScope("sandbox");
    expect(getCharacterKey()).toBeNull();
    expect(isUnlocked("s1")).toBe(false);
    expect(loadNote("gilda")).toBeNull();
    expect(loadVisited().size).toBe(0);

    setPlayerScope("main");
    expect(getCharacterKey()).toBe("key-of-main");
    expect(loadNote("gilda")?.text).toBe("owes us money");
    expect([...loadVisited()]).toEqual(["gilda"]);
  });

  it("re-reads visited places when the atlas names its campaign after mount", () => {
    setPlayerScope("sandbox");
    markVisited("gilda");
    setPlayerScope(null);
    const { result } = renderHook(() => useVisitedPlaces());
    expect(result.current.visited.size).toBe(0);
    act(() => setPlayerScope("sandbox"));
    expect([...result.current.visited]).toEqual(["gilda"]);
  });
});
