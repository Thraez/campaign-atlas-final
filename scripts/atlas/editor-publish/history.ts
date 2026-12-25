/**
 * What the commits that aren't on main yet hold (R-88). A push sends every one
 * of them, and the repository is public: a file that was committed and deleted
 * again can still be read there. The checks before a push look at the files on
 * disk, so this looks at the commits.
 */
import { playerKeys } from "../../check-player-secrets";
import { readHosting } from "../hosting";
import { kindOf, textSearch } from "../secretSearch";
import { SyncMapUnreadableError, vaultNoteTest } from "../vaultContent";
import { configPathOf } from "./content";
import { git, readBlobs } from "./git";
import { JobFailure } from "./jobs";

/**
 * Every commit, also on a branch merged in that ends as it began: git passes
 * over those unasked. `-c` names what a merge itself added, not what it only
 * took over from main.
 */
export const EVERY_COMMIT = ["log", "--full-history", "-c"];

const PICTURE_OR_SOUND = /\.(png|jpe?g|webp|gif|avif|ogg|mp3|m4a|aac|wav)$/i;

const fail = (message: string, detail?: string): never => {
  throw new JobFailure([{ message, detail }]);
};

interface Sent {
  file: string;
  text: string;
}

/** Every text file under `folder` as each commit in `from..HEAD` wrote it. */
async function sentTexts(root: string, from: string, folder: string): Promise<Sent[]> {
  const args = ["--format=", "--raw", "--no-abbrev", "--no-renames", "-z", `${from}..HEAD`];
  const log = await git(root, [...EVERY_COMMIT, ...args, "--", folder]);
  if (log.ok === false)
    return fail("Git stopped with an error. What it said is below.", log.error.slice(-1500));
  // ":100644 100644 <old> <new> M", then the path. A merge has a mode and an old one for each parent.
  const parts = log.out.split("\0");
  const files: { file: string; sha: string }[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].trimStart().startsWith(":")) continue;
    const sha = parts[i].trim().split(" ").at(-2)!;
    const file = parts[++i];
    if (!/^0+$/.test(sha) && !PICTURE_OR_SOUND.test(file)) files.push({ file, sha });
  }
  const blobs = await readBlobs(root, [...new Set(files.map((f) => f.sha))]);
  return files.map(({ file, sha }) => ({ file, text: blobs.get(sha)! }));
}

const listed = (files: string[]) => [...new Set(files)].slice(0, 20).join("\n");

/** Refuse when a commit in `from..HEAD` holds a player's key or, while the repository is public, a vault note. */
export async function nothingPrivate(
  root: string,
  from: string,
  folder: string,
  contentDir: string,
): Promise<void> {
  const sent = await sentTexts(root, from, folder);
  const keys = textSearch(playerKeys(contentDir));
  const withKey = sent.filter((s) => keys(s.text, kindOf(s.file)).length > 0);
  if (withKey.length > 0) {
    fail(
      "A player's key is written in these files. Everyone can read what is sent, so nothing was sent. Take the key out, or give that player a new one.",
      listed(withKey.map((s) => s.file)),
    );
  }
  const notes = sent.filter((s) => /\.md$/i.test(s.file));
  if (notes.length === 0 || readHosting(root, configPathOf(root)) === "private") return;
  let fromVault: ReturnType<typeof vaultNoteTest>["fromVault"];
  try {
    ({ fromVault } = vaultNoteTest(root));
  } catch (e) {
    if (!(e instanceof SyncMapUnreadableError)) throw e;
    return fail(
      "The atlas can't tell which notes come from your vault, so nothing was sent.",
      e.message,
    );
  }
  const bad: string[] = [];
  for (const { file, text } of notes) if (await fromVault(text, file)) bad.push(file);
  if (bad.length > 0) {
    fail(
      "An earlier version that would be sent along holds notes from your vault. Everyone could read them, even if you deleted the files since, so nothing was sent. In git, make a new branch from main with only the atlas as it is now.",
      listed(bad),
    );
  }
}
