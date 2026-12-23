/** A failed build or scan in words the DM can act on, each with where to look. */
import type { Finding } from "../../../src/editor/publish/types";
import { MISSING_ARTIFACT_MSG, MSG } from "../publishScan";
import { MISSING_ARTIFACT_EXIT } from "../scanRegistry";
import type { ScanReport } from "../scanReport";
import { locate, type Content } from "./content";

/** The rest of a long list says nothing new. */
const MAX_FINDINGS = 30;

/** What `build-atlas.ts` refuses, by its exit code. */
const BUILD: Record<number, string> = {
  1: "Something in the atlas's files isn't right.",
  2: "Two things have the same id.",
  3: "A visibility isn't one the atlas knows, so it can't tell who may see this.",
  4: "A picture or sound that players need is missing.",
  5: "Something players see names a relationship with something hidden.",
  6: "An area players see belongs to something hidden.",
  7: "A route players see belongs to something hidden.",
  8: "A note players read links to something hidden from them.",
  9: "A picture or sound is of a type browsers can't show.",
  10: "Something hidden has the same name as something players see. Rename one of them.",
  11: "A world has a setting for a note that isn't there.",
  12: "The name of something hidden would reach players.",
  22: "Two sound areas on a map can't be told apart.",
};

function unique(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  return findings
    .filter((f) => {
      const key = JSON.stringify([
        f.message,
        f.campaign,
        f.file,
        f.line,
        f.target,
        f.file ? "" : f.detail,
      ]);
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, MAX_FINDINGS);
}

/** Findings of a player build that ended with `code`. `campaign` when it built only that one. */
export function explainBuild(
  c: Content,
  code: number,
  lines: string[],
  campaign?: string,
): Finding[] {
  const message = BUILD[code] ?? "The player site can't be built.";
  const end = lines.lastIndexOf("Nothing written.");
  const said = end < 0 ? lines : lines.slice(0, end);
  // The refusal: its headline, and what it lists below.
  let head = said.length - 1;
  while (head > 0 && /^\s/.test(said[head])) head--;
  const headline = said[head] ?? "";
  const failed = c.campaigns.find((x) => headline.startsWith(`campaign ${x.id}: `))?.id ?? campaign;
  const listed = said.slice(head + 1);
  const errors = said.filter((l) => /^\s*✗/.test(l));
  const hints = said.filter(
    (l) => /^\s*!/.test(l) && /leak|invalid|missing|duplicate|unsupported|not found/i.test(l),
  );
  const about = [errors, listed, hints].find((l) => l.length > 0) ?? [headline];
  return unique(
    about.map((l) => {
      const detail = l.trim().replace(/^[✗!]\s*/, "");
      return {
        message,
        detail,
        campaign: c.campaigns.find((x) => x.id === failed)?.name,
        ...locate(c, detail, failed),
      };
    }),
  );
}

/** Findings of one failed scan. */
export function explainScan(c: Content, r: ScanReport): Finding[] {
  const campaign = c.campaigns.find((x) => x.id === r.campaign)?.name;
  if (r.code === MISSING_ARTIFACT_EXIT) {
    return [{ message: MISSING_ARTIFACT_MSG, detail: r.lines.join("\n").trim(), campaign }];
  }
  const said = r.lines.filter(
    // The size check also lists what is only worth knowing.
    (l) => l.trim() && (r.scan !== "audit-assets" || /\(error\)|:: FAIL$/.test(l)),
  );
  const found = said.filter((l) => /^\s/.test(l));
  return unique(
    (found.length > 0 ? found : said.length > 0 ? said : [r.label]).map((l) => {
      const scan =
        r.scan !== "check-no-secrets"
          ? r.scan
          : /EDITOR LEAK/.test(l)
            ? "check-no-secrets-editor"
            : "check-no-secrets-dm";
      return { message: MSG[scan], detail: l.trim(), campaign, ...locate(c, l, r.campaign) };
    }),
  );
}
