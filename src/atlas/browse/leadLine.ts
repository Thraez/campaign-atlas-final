/**
 * What a list says about an entry: its summary, else the first sentence of its
 * note. Reads only what already ships in the player atlas.
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import type { Entity } from "@/atlas/content/schema";
import { searchBodyText } from "@/atlas/search/search";

const MAX = 160;

const cache = new WeakMap<Entity, string>();

export function leadLine(e: Entity): string {
  const summary = e.summary?.trim();
  if (summary) return summary;
  let line = cache.get(e);
  if (line === undefined) cache.set(e, (line = firstSentence(e.body ?? "")));
  return line;
}

export function firstSentence(markdown: string): string {
  const text = searchBodyText(
    markdown
      // Headings, pictures and callout titles aren't sentences.
      .replace(/^\s*#{1,6}\s.*$/gm, " ")
      .replace(/!\[\[[^\]]*]]/g, " ")
      .replace(/^\s*>?\s*\[![^\]]*].*$/gm, " ")
      .replace(/<[^>]*>/g, " ")
      // Emphasis goes without leaving a gap before the full stop.
      .replace(/\*+|~~|`+/g, "")
      .replace(/(^|\s)_+|_+(?=[\s.,;:!?]|$)/gm, "$1"),
  ).replace(/^(?:[-|:\s]|\d+\.\s)+/, "");
  // A full stop after a few letters is an abbreviation ("St. Orrin's").
  const end = /^.{5,}?[.!?]["'”’)]*(?=\s|$)/.exec(text)?.[0] ?? text;
  if (end.length <= MAX) return end;
  return `${end.slice(0, MAX).replace(/\s+\S*$/, "")}…`;
}

/** The start of a player's own note, on one line. */
export function noteStart(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= MAX ? line : `${line.slice(0, MAX).replace(/\s+\S*$/, "")}…`;
}
