/** Small things that would make the players' atlas better (R-73). They stop nothing. */
import type { Finding } from "../../../src/editor/publish/types";
import { knownByTarget, lineOfId, linesOf, type Content, type Known } from "./content";

const said = (v: unknown) => typeof v === "string" && v.trim() !== "";

/** Why a sound meant for players reaches none of them. */
const SILENT: Record<string, string> = {
  fogged: "Part of it is under fog.",
  "region-hidden": "Its area is hidden from them.",
  "in-hidden-region": "It is inside an area hidden from them.",
  "ground-fogged": "It lies over fog, on a map above.",
  "ground-in-hidden-region": "It lies over an area hidden from them, on a map above.",
};

export function publishTips(c: Content): Finding[] {
  const find = knownByTarget(c.known);
  const ships = (k: Known | undefined): k is Known => !!k && k.shipsTo.size > 0;
  const ids = new Set(c.loaded.notes.map((n) => n.note.id));
  const out: Finding[] = [];

  for (const { note } of c.loaded.notes) {
    const k = find({ kind: "note", note: note.id });
    if (!ships(k)) continue;
    const at = { file: k.file, target: k.target };
    if (!said(note.atlas.summary ?? note.data.summary)) {
      out.push({ message: `${note.title} has no summary.`, ...at });
    }
    if (!said(note.type)) out.push({ message: `${note.title} has no type.`, ...at });
    const links = note.atlas.relationships;
    for (const r of Array.isArray(links) ? links : []) {
      const to = (r as { entity?: unknown } | null)?.entity;
      if (typeof to === "string" && to.trim() && !ids.has(to.trim())) {
        out.push({
          message: `${note.title} names a relationship with "${to}", but there is no such note.`,
          ...at,
        });
      }
    }
  }

  for (const m of c.loaded.model.worlds.flatMap((w) => w.maps)) {
    const map = find({ kind: "map", mapId: m.id });
    if (!ships(map)) continue;
    const text = linesOf(c, map.file);
    const at = { file: map.file, line: lineOfId(text, m.id), target: map.target };
    if (m.layers.length === 0) out.push({ message: `${m.name} has no picture.`, ...at });
    for (const r of m.regions ?? []) {
      const area = find({ kind: "region", mapId: m.id, regionId: r.id });
      if (!ships(area)) continue;
      const outside = r.points.some(([x, y]) => x < 0 || y < 0 || x > m.width || y > m.height);
      if (!outside) continue;
      out.push({
        message: `The area ${r.name ?? r.id} goes over the edge of ${m.name}.`,
        file: area.file,
        line: lineOfId(text, r.id),
        target: area.target,
      });
    }
    for (const s of m.sound ?? []) {
      const seen = c.resolved
        .filter((r) => r.maps.some((v) => v.id === m.id && v.ships))
        .flatMap((r) => r.sound.filter((v) => v.map === m.id && v.id === s.id));
      // One kept from players on purpose is no mistake.
      const why = seen.map((v) => SILENT[v.reason]).find(Boolean);
      if (!why || seen.some((v) => v.ships)) continue;
      out.push({
        message: `Nobody hears a sound on ${m.name}. ${why}`,
        ...at,
        line: lineOfId(text, s.id),
      });
    }
  }
  return out;
}
