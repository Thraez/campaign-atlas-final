/** Secrets the build would leave out of the player site, for the DM to put right first (R-72). */
import fs from "node:fs";
import path from "node:path";
import type { Finding } from "../../../src/editor/publish/types";
import { isInText, noteSecrets, secretProblem } from "../../../src/atlas/content/noteSecrets";
import {
  characterKeysPath,
  parseCharacterKeys,
} from "../../../src/atlas/secrets/characterKeysFile";
import type { Content } from "./content";
import { isPublic, partCharacters } from "./hiddenParts";

/** The characters of a world that have a key. Never the keys. */
function charactersOf(contentRoot: string, world: string): string[] {
  const file = characterKeysPath(contentRoot, world);
  const keys = fs.existsSync(file) ? parseCharacterKeys(fs.readFileSync(file, "utf8")) : null;
  return keys?.ok ? keys.entries.filter((e) => e.key).map((e) => e.name) : [];
}

export function secretWarnings(c: Content): Finding[] {
  // Looked up, not searched: one search through every note, for every note (R-84).
  // The first note with an id counts.
  const byId = new Map([...c.loaded.notes].reverse().map((n) => [n.note.id, n]));
  return c.known.flatMap((k): Finding[] => {
    if (k.target.kind !== "note" || k.shipsTo.size === 0) return [];
    const { note: id } = k.target;
    const known = byId.get(id)!;
    const { world, note } = known;
    const raw = fs.readFileSync(path.resolve(c.root, k.file), "utf8");
    const all = noteSecrets(raw);
    const inParts = partCharacters(c, known);
    if (all.length === 0 && inParts.length === 0) return [];
    const characters = charactersOf(c.cfg.contentRoot, world);
    const at = { file: k.file, target: k.target };
    const kept = all.filter((s) => s.lock === "character" && !secretProblem(s, all, characters));
    const reading = inParts.filter((who) => characters.includes(who));
    const names = [...new Set([...kept.map((s) => s.who), ...reading])].join(", ");
    const noKey = inParts.filter((who) => !characters.includes(who));
    const onlyHere: Finding[] = names
      ? [
          {
            message: `${note.title} has a secret for ${names}. GitHub leaves it out of the site unless it has the player keys too. The editor can't see whether it does.`,
            detail:
              "To give GitHub the keys, or to give them again after a key changed: Settings of the world, Player keys, Copy for GitHub. The panel says where to paste them.",
            ...at,
          },
        ]
      : [];
    const locked = all.filter((s) => s.reveal.trim());
    const password = locked.some((s) => s.password);
    const readable: Finding[] =
      locked.length > 0 && isPublic(c)
        ? [
            {
              message: `This atlas is public: anyone can read ${locked.length === 1 ? "the secret" : "the secrets"} in ${note.title}${password ? " and the password" : ""} on GitHub.`,
              detail:
                "The site itself keeps it locked. Make the atlas private to hide it on GitHub.",
              ...at,
            },
          ]
        : [];
    const problems = all.flatMap((s): Finding[] => {
      const problem = secretProblem(s, all, characters);
      if (problem) {
        const message = `A secret in ${note.title} is left out of the player site.`;
        return [{ message, detail: problem, ...at }];
      }
      if (s.lock === "password" && !isInText(raw, s.id)) {
        const message = `A secret in ${note.title} has no place in the text, so players can't find it.`;
        return [{ message, ...at }];
      }
      return [];
    });
    const leftOut = noKey.map((who): Finding => ({
      message: `A hidden part of ${note.title} for ${who} is left out of the player site.`,
      detail: `${who} has no player key yet, so nobody could open it.`,
      ...at,
    }));
    return [...readable, ...onlyHere, ...problems, ...leftOut];
  });
}
