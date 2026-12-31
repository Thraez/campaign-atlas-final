// @vitest-environment node
/**
 * Random days with a vault (R-132): a name that Sync ever saw on a hidden note goes from the list
 * only when the DM took it off that note, a note for players has it, or the DM answered for it.
 * And one answer always ends the question. Seeded, so a failure comes back; it prints the shortest.
 */
import { expect, it } from "vitest";
import { lookAtVault, type VaultMemory } from "../../../scripts/atlas/vaultMemory";
import type { VaultNames } from "../../../scripts/atlas/vaultNames";

/** Raise it for a long run: `VAULT_DAYS=30000`. */
const DAYS = Number(process.env.VAULT_DAYS ?? 1500);
const STEPS = 14;

interface Note {
  id: number;
  title: string;
  aliases: string[];
  players?: boolean;
  /** Its properties can't be read: only the file name is known. */
  broken?: boolean;
}
type Vault = Map<string, Note>;

const random = (seed: number) => () =>
  (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const stem = (p: string) => p.slice(p.lastIndexOf("/") + 1, -3);
const namesOf = (p: string, n: Note) =>
  n.broken ? [stem(p)] : [...new Set([stem(p), n.title, ...n.aliases])];

/** What went wrong on this day, or null. */
function day(seed: number): { wrong: string; log: string[] } | null {
  const r = random(seed * 7919);
  for (let i = 0; i < 5; i++) r();
  const pick = <T>(all: Iterable<T>): T => {
    const a = [...all];
    return a[Math.floor(r() * a.length)];
  };
  const log: string[] = [];
  let ids = 0;
  let words = 0;
  // Now and then a name that is there already, or was.
  const word = () => (words > 3 && r() < 0.1 ? `N${1 + Math.floor(r() * words)}` : `N${++words}`);
  const add = (to: Vault) => {
    const name = word();
    const p = `${r() < 0.3 ? "H/Sub" : "H"}/${name}.md`;
    if (to.has(p)) return;
    const aliases = r() < 0.3 ? [word()] : [];
    const players = r() < 0.2;
    to.set(p, { id: ++ids, title: name, aliases, ...(players && { players }) });
    log.push(`add ${[name, ...aliases].join("/")}${players ? " for players" : ""}`);
  };
  const vaultOf = (size: number) => {
    const v: Vault = new Map();
    for (let i = 0; i < size; i++) add(v);
    return v;
  };
  const main = vaultOf(2 + Math.floor(r() * 5));
  let away: Vault = new Map();
  log.push("other vault:");
  const other = vaultOf(1 + Math.floor(r() * 7));
  // Another vault may well have a note at the same path.
  if (r() < 0.3) other.set(pick(main.keys()), { id: ++ids, title: "Else", aliases: [] });
  log.push("then:");

  let memory: VaultMemory | null = null;
  let list = new Set<string>();
  let why: ReturnType<typeof lookAtVault>["why"] = null;
  /** The note of each synced path. */
  const synced = new Map<string, number>();
  /** Each name of each hidden note that a check saw, by its path: `path name`. */
  const owed = new Map<string, { name: string; path: string }>();

  const check = (vault: Vault, isWhole = false, saidGone?: string[]): string | null => {
    const notes: VaultNames["notes"] = {};
    const [hidden, open] = [new Set<string>(), new Set<string>()];
    let complete = true;
    for (const [p, n] of vault) {
      const names = namesOf(p, n);
      if (n.broken) complete = false;
      const forPlayers = n.players && !n.broken;
      notes[p] = { names, ...(!forPlayers && { hidden: true }) };
      for (const name of names) (forPlayers ? open : hidden).add(name);
    }
    const found: VaultNames = {
      names: [...hidden].filter((n) => !open.has(n)),
      open: [...open],
      notes,
      complete,
    };
    // One with its file name and all its names in another folder: it moved.
    for (const p of new Set([...owed.values()].map((o) => o.path))) {
      if (vault.has(p)) continue;
      const mine = [...owed].filter(([, o]) => o.path === p);
      const to = Object.keys(notes).find(
        (q) =>
          stem(q) === stem(p) &&
          notes[q].hidden &&
          mine.every(([, o]) => notes[q].names.includes(o.name)),
      );
      if (!to) continue;
      for (const [key, o] of mine) {
        owed.delete(key);
        owed.set(`${to} ${o.name}`, { name: o.name, path: to });
      }
    }
    const there = new Set([...vault.values()].map((n) => n.id));
    const followed = [...synced].flatMap(([p, id]) => (!vault.has(p) && there.has(id) ? [p] : []));
    for (const [key, o] of owed) {
      const answered = saidGone
        ? saidGone.includes(o.path)
        : !followed.includes(o.path) && !memory?.notes[o.path]?.renamed;
      const note = vault.get(o.path);
      // Taken off the note, or another note stands there now: to Sync that is the same.
      if (note && !note.broken && !notes[o.path].names.includes(o.name)) owed.delete(key);
      if (isWhole && vault.size > 0 && !note && answered) owed.delete(key);
    }
    const look = lookAtVault(
      memory,
      { folders: ["H", "H/Sub"], files: [...vault.keys()] },
      { saved: { H: "dm" }, never: [], ignored: () => false },
      { lost: [], known: ["H"] },
      found,
      { rule: () => "dm", hadNames: list.size > 0, isWhole, saidGone, followed, sure: followed },
    );
    memory = JSON.parse(JSON.stringify(look.memory)) as VaultMemory;
    why = look.why;
    // As `planImport` and `saveVaultNames` do.
    const now = [...found.names, ...look.goneNames.filter((n) => !open.has(n))];
    list = new Set(
      why === null && complete ? now : [...[...list].filter((n) => !open.has(n)), ...now],
    );
    for (const p of vault.keys()) {
      if (notes[p].hidden) {
        for (const name of notes[p].names) owed.set(`${p} ${name}`, { name, path: p });
      }
    }
    for (const [key, o] of owed) {
      if (open.has(o.name)) owed.delete(key);
      else if (!list.has(o.name)) return `${o.name} is lost`;
    }
    return null;
  };
  /** Presses the button of the question. */
  const answer = () => {
    if (why === null || (why !== "unsure" && !("missing" in why))) return null;
    const gone = why !== "unsure" && why.deleted ? why.missing : undefined;
    log.push(`answer ${gone ? `gone ${gone.join(", ")}` : "whole"}`);
    return check(main, true, gone);
  };
  const rewrite = (p: string, to: Partial<Note>) => main.set(p, { ...main.get(p)!, ...to });

  const steps: [number, () => string | null | void][] = [
    [3, () => add(main)],
    [
      3,
      () => {
        const p = pick(main.keys());
        log.push(`delete ${p}`);
        main.delete(p);
      },
    ],
    [
      3,
      () => {
        const from = pick(main.keys());
        const to = `H/${word()}.md`;
        if (main.has(to)) return;
        log.push(`rename ${from} ${to}`);
        const n = main.get(from)!;
        main.delete(from);
        main.set(to, { ...n, title: stem(to) });
      },
    ],
    [
      1,
      () => {
        const from = pick(main.keys());
        const to = `${from.startsWith("H/Sub/") ? "H" : "H/Sub"}/${stem(from)}.md`;
        if (main.has(to)) return;
        log.push(`move ${from} ${to}`);
        main.set(to, main.get(from)!);
        main.delete(from);
      },
    ],
    [
      2,
      () => {
        const some = r() < 0.3 ? 1 : 0.6;
        for (const [p, n] of [...main]) {
          if (r() < some) {
            away.set(p, n);
            main.delete(p);
          }
        }
        log.push(`away ${[...away.keys()].join(", ")}`);
      },
    ],
    [
      2,
      () => {
        for (const [p, n] of away) if (!main.has(p)) main.set(p, n);
        away = new Map();
        log.push("back");
      },
    ],
    [
      1,
      () => {
        const p = pick(main.keys());
        const aliases = r() < 0.5 ? [] : [word()];
        log.push(`aliases of ${p}: ${aliases.join()}`);
        rewrite(p, { aliases });
      },
    ],
    [
      1,
      () => {
        const p = pick(main.keys());
        const players = !main.get(p)!.players;
        log.push(`${p} ${players ? "for players" : "hidden"}`);
        rewrite(p, { players });
      },
    ],
    [
      1,
      () => {
        const p = pick(main.keys());
        const broken = !main.get(p)!.broken;
        log.push(`${p} ${broken ? "broken" : "mended"}`);
        rewrite(p, { broken });
      },
    ],
    [
      1,
      () => {
        log.push("check the other vault");
        return check(other);
      },
    ],
    [
      3,
      () => {
        log.push("check");
        return check(main);
      },
    ],
    [
      2,
      () => {
        log.push("sync");
        const wrong = check(main);
        const there = new Map([...main].map(([p, n]) => [n.id, p]));
        for (const [p, id] of [...synced]) if (there.has(id)) synced.delete(p);
        for (const [id, p] of there) synced.set(p, id);
        return wrong;
      },
    ],
    [3, answer],
  ];
  const sum = steps.reduce((n, [w]) => n + w, 0);
  for (let i = 0; i < STEPS; i++) {
    if (main.size === 0) add(main);
    let at = r() * sum;
    const [, step] = steps.find(([w]) => (at -= w) < 0) ?? steps[0];
    const wrong = step();
    if (wrong) return { wrong, log };
  }
  // With everything readable and nothing moving, one answer ends it.
  if (main.size === 0) add(main);
  for (const n of main.values()) n.broken = false;
  log.push("check");
  const wrong = check(main) ?? answer();
  if (wrong) return { wrong, log };
  return why === null ? null : { wrong: "still asks", log };
}

it("no hidden name goes without an answer, and one answer is enough", () => {
  const bad: Record<string, { times: number; log: string[] }> = {};
  for (let seed = 1; seed <= DAYS; seed++) {
    const found = day(seed);
    if (!found) continue;
    const kind = found.wrong.replace(/N\d+/, "a name");
    const log = [...found.log, found.wrong];
    const b = (bad[kind] ??= { times: 0, log });
    b.times++;
    if (log.length < b.log.length) b.log = log;
  }
  expect(bad).toEqual({});
});
