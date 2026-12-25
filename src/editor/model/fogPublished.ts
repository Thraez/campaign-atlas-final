/** Whether a map's fog is published as it is here, and since when, in words (R-73). */
import type { CampaignFileV2 } from "@/atlas/content/schemaV2";
import { campaignFile, readSourceFile } from "@/atlas/content/v2SourceSet";

/** `text` null: the campaign isn't on `main`. `known` false: there is no `main` to ask. */
export type PublishedReply =
  { known: false } | { known: true; at: string | null; text: string | null };

/** The same whatever order the keys were written in. */
const plain = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  ) ?? "";

const day = (at: string) => new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });

/** What to say, or null when there is no published version to ask. */
export function publishedText(
  r: PublishedReply,
  campaign: CampaignFileV2,
  mapId: string,
  isPublic: boolean,
): string | null {
  if (!r.known) return null;
  if (r.text === null) return "This campaign was never published.";
  const read = readSourceFile(campaignFile(campaign.id), r.text);
  if (!read.ok || read.value.kind !== "campaign") return null;
  // A new atlas in the old one's place keeps the id of its first campaign (`atlas:new --replace`).
  // Another name and not one map in common: what is published is that old campaign.
  const then = read.value.file;
  const maps = Object.keys(then.maps);
  if (
    then.name !== campaign.name &&
    maps.length > 0 &&
    !maps.some((id) => Object.hasOwn(campaign.maps, id))
  ) {
    return "This campaign was never published.";
  }
  const on = (c: CampaignFileV2) => (Object.hasOwn(c.maps, mapId) ? c.maps[mapId] : undefined);
  const same = plain(on(then)) === plain(on(campaign));
  const last = r.at ? ` Players last got changes to this campaign on ${day(r.at)}.` : "";
  const merged = r.at ? ` This campaign last changed on GitHub on ${day(r.at)}.` : "";
  if (isPublic) {
    return `${same ? "Published as it is here." : "Your changes to this map aren't published yet."}${last}`;
  }
  return `${same ? "GitHub has it as it is here. Players get it when you send their site." : "Your changes to this map aren't published yet."}${merged}`;
}
