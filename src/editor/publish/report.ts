/** A publish check as text, to copy or keep (R-73). For the DM: it may name hidden things. */
import type { Finding, Job, PlayerChange } from "./types";

const RESULT: Record<Job["state"], string> = {
  running: "still running",
  done: "every check passed",
  failed: "it can't be published yet",
  stopped: "stopped",
};
export const HOW: Record<PlayerChange["how"], string> = {
  new: "New",
  changed: "Changed",
  gone: "Gone",
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const findingText = (f: Finding) =>
  [
    `- ${f.campaign ? `${f.campaign}: ` : ""}${f.message}`,
    ...(f.file ? [`  ${f.file}${f.line ? `, line ${f.line}` : ""}`] : []),
    ...(f.notes?.list ?? []).map((n) => `  - ${n.title} (${n.where})`),
    ...[...(f.names ?? []), ...(f.vaultNotes ?? []).map((n) => n.title)].map((n) => `  - ${n}`),
    ...(f.detail ? f.detail.split("\n").map((l) => `  ${l}`) : []),
  ].join("\n");

const section = (title: string, lines: readonly string[]) =>
  lines.length > 0 ? [`## ${title}`, "", ...lines, ""] : [];

export function reportText(job: Job): string {
  const { check } = job;
  const changes = (check?.campaigns ?? []).flatMap((c) => [
    `- ${c.name}: ${plural(c.gets.notes, "note")}, ${plural(c.gets.maps, "map")}, ${plural(c.gets.pins, "pin")}. ` +
      (c.isNew ? "Never published before." : `${plural(c.changes.length, "change")}.`),
    ...c.changes.map(
      (ch) => `  - ${HOW[ch.how]} ${ch.what}: ${ch.name}${ch.on ? ` on ${ch.on}` : ""}`,
    ),
  ]);
  return [
    "# Publish check",
    "",
    `${job.endedAt ? `${new Date(job.endedAt).toLocaleString()}: ` : ""}${RESULT[job.state]}.`,
    "This is for the DM. It can name things players must not know.",
    "",
    ...section("What is wrong", job.findings.map(findingText)),
    ...section("What changes for players", [
      ...(check?.behind ? ["GitHub has newer changes to the atlas than this computer."] : []),
      ...(check?.noComparison ? [check.noComparison] : []),
      ...changes,
    ]),
    ...section("Worth a look", (check?.warnings ?? []).map(findingText)),
    ...section("Tips", (check?.tips ?? []).map(findingText)),
    ...section(
      "Passed",
      (check?.passed ?? []).map(
        (p) => `- ${p.what}${p.campaigns.length > 0 ? ` (${p.campaigns.join(", ")})` : ""}`,
      ),
    ),
  ]
    .join("\n")
    .trimEnd()
    .concat("\n");
}
