/**
 * What the player preview (E11) and Publish (E12) tell the editor about the
 * long job they run on the dev server. `scripts/atlas/editor-publish/` fills
 * these in. DM-only: they name hidden things, and nothing here is ever built
 * into a player site.
 */
export type JobKind = "preview" | "check" | "push";

export interface JobStep {
  label: string;
  state: "waiting" | "running" | "done" | "failed";
  /** How far it is, such as "12 of 40". */
  detail?: string;
}

/** What "Show in editor" selects. */
export type Target =
  | { kind: "map"; mapId: string }
  | { kind: "region"; mapId: string; regionId: string }
  | { kind: "route"; mapId: string; routeId: string }
  | { kind: "note"; note: string };

/** Something that stops the publish, or a warning that doesn't. */
export interface Finding {
  message: string;
  /** The exact words of the build or scan. */
  detail?: string;
  /** The campaign's name. */
  campaign?: string;
  file?: string;
  line?: number;
  target?: Target;
  /** Notes to set to DM only from here, for one campaign. */
  notes?: { campaign: string; list: FoundNote[] };
  /** The notes from the vault that a public atlas may not hold. `path`: from the content folder. */
  vaultNotes?: { path: string; title: string }[];
  /** What it is about, when one message says it of several things. */
  names?: string[];
}

/** A note players find only by search or a link. */
export interface FoundNote {
  note: string;
  title: string;
  /** Where its pins are, that these players don't see. */
  where: string;
}

export type ChangedKind =
  "campaign" | "world" | "calendar" | "ocean" | "map" | "note" | "pin" | "area" | "route" | "sound";

export interface PlayerChange {
  what: ChangedKind;
  how: "new" | "gone" | "changed";
  name: string;
  /** The map a pin, area or route is on. */
  on?: string;
}

export interface CampaignChanges {
  id: string;
  name: string;
  /** Never published before, so all of it is new. */
  isNew: boolean;
  changes: PlayerChange[];
  /** All its players get, changed or not. */
  gets: { notes: number; maps: number; pins: number };
}

/** A safety check that found nothing. */
export interface PassedCheck {
  what: string;
  /** The names of the campaigns it was run for; none for the content folder itself. */
  campaigns: string[];
}

export interface PreviewResult {
  url: string;
  campaign: string;
  name: string;
  builtAt: string;
  /** How many scans passed on it. */
  scans: number;
}

export interface CheckResult {
  warnings: Finding[];
  /** Small things that could be better. */
  tips: Finding[];
  /** Every safety check that passed, once they ran. */
  passed: PassedCheck[];
  /** Null until the campaigns are built, or when there is nothing to compare with. */
  campaigns: CampaignChanges[] | null;
  /** This copy lacks atlas changes that are published already. */
  behind?: true;
  /** Why there is nothing to compare with. */
  noComparison?: string;
}

export interface PushResult {
  branch: string;
  /** False: everything that is here is published already. */
  sent: boolean;
  /** GitHub's page to open the pull request; null when the remote isn't on GitHub. */
  compareUrl: string | null;
  /** GitHub's page to send a private site with, the same way. */
  sendUrl: string | null;
}

export interface Job {
  kind: JobKind;
  /** "stopped": the DM stopped it. */
  state: "running" | "done" | "failed" | "stopped";
  /** ISO date and time, once it is over. */
  endedAt?: string;
  steps: JobStep[];
  /** Why it failed. */
  findings: Finding[];
  preview?: PreviewResult;
  check?: CheckResult;
  push?: PushResult;
}
