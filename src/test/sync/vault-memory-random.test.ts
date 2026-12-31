// @vitest-environment node
/**
 * Random days with a vault (R-132): a name that Sync ever saw on a hidden note goes from the list
 * only when the DM took it off that note, a note for players has it, or the DM answered for it.
 * And one answer always ends the question. Seeded, so a failure comes back; it prints the shortest.
 */
import { expect, it } from "vitest";
import { lookAtVault, type VaultMemory } from "../../../scripts/atlas/vaultMemory";
import { splitNames, type VaultNames } from "../../../scripts/atlas/vaultNames";

/** Raise it for a long run: `VAULT_DAYS=30000`. */
const DAYS = Number(process.env.VAULT_DAYS ?? 1500);
const STEPS = 14;

interface Note {
  id: number;
  title: string;
  aliases: string[];
  players?: boolean;
  /** Its properties can't be read, it is over 1 MB, or a file of 0 bytes: only the file name is known. */
  broken?: "broken" | "large" | "empty";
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
    const p = `${pick(["H", "H", "H/Sub", "P"])}/${name}.md`;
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

  /** The names players know of a note, by its path. */
  const known = new Map<string, string[]>();

  const check = (vault: Vault, isWhole = false, saidGone?: string[]): string | null => {
    const notes: VaultNames["notes"] = {};
    for (const [p, n] of vault) {
      // As `collectVaultNames` does: one that isn't read goes by its folder, a broken one is hidden.
      const forPlayers = !n.broken ? n.players : n.broken !== "broken" && p.startsWith("P/");
      notes[p] = {
        names: namesOf(p, n),
        ...(!forPlayers && { hidden: true }),
        ...(n.broken === "large" && { unread: "all" }),
        ...(n.broken === "broken" && { unread: "properties" }),
        ...(n.broken === "empty" && { empty: true }),
      };
    }
    const found: VaultNames = {
      ...splitNames(notes),
      notes,
      complete: ![...vault.values()].some((n) => n.broken === "large" || n.broken === "broken"),
    };
    // One with its file name and all its names in another folder: it moved.
    for (const p of new Set([...owed.values()].map((o) => o.path))) {
      if (vault.has(p)) continue;
      const mine = [...owed].filter(([, o]) => o.path === p);
      const to = Object.keys(notes).find((q) => {
        if (stem(q) !== stem(p)) return false;
        const its = [...owed.values()].flatMap((o) => (o.path === q ? [o.name] : []));
        const now = notes[q].names;
        // An empty file counts as missing while more is known of it.
        const has =
          vault.get(q)!.broken === "empty"
            ? notes[q].hidden && its.every((x) => now.includes(x))
            : notes[q].hidden || its.length > 0;
        return has && mine.every(([, o]) => now.includes(o.name) || its.includes(o.name));
      });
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
      const file = vault.get(o.path);
      const note = file?.broken === "empty" ? undefined : file;
      // Taken off the note, or another note stands there now: to Sync that is the same.
      if (note && !note.broken && !notes[o.path].names.includes(o.name)) owed.delete(key);
      if (isWhole && vault.size > 0 && !note && answered) owed.delete(key);
    }
    // What players may know: of a note that can't be read, only if nothing of it was hidden.
    const open = new Set<string>();
    for (const [p, n] of vault) {
      if (notes[p].hidden) known.delete(p);
      else if (!n.broken) known.set(p, notes[p].names);
      else if ([...owed.values()].some((o) => o.path === p)) continue;
      else if (n.broken === "empty") known.set(p, notes[p].names);
      else known.set(p, [...notes[p].names, ...(known.get(p) ?? [])]);
      for (const name of known.get(p) ?? []) open.add(name);
    }
    const look = lookAtVault(
      memory,
      { folders: ["H", "H/Sub", "P"], files: [...vault.keys()] },
      { saved: { H: "dm", P: "players" }, never: [], ignored: () => false },
      { lost: [], known: ["H", "P"] },
      found,
      {
        rule: (p) => (p.startsWith("P/") ? "players" : "dm"),
        hadNames: list.size > 0,
        isWhole,
        saidGone,
        followed,
        sure: followed,
      },
    );
    memory = JSON.parse(JSON.stringify(look.memory)) as VaultMemory;
    why = look.why;
    // As `planImport` and `saveVaultNames` do.
    const shown = new Set(look.found.open);
    const now = [...look.found.names, ...look.goneNames.filter((n) => !shown.has(n))];
    list = new Set(
      why === null && look.found.complete
        ? now
        : [...[...list].filter((n) => !shown.has(n)), ...now],
    );
    if (!look.found.complete) return "the list never gets shorter";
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
        const broken = main.get(p)!.broken
          ? undefined
          : pick(["broken", "large", "empty"] as const);
        log.push(`${p} ${broken ?? "mended"}`);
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
  // With nothing moving, one answer ends it.
  if (main.size === 0) add(main);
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
