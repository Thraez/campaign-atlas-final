/**
 * What `atlas:publish` does with v2 content before it builds (R-82), by the
 * same code as the editor's check: it stops at files too big to send, and
 * brings "Recently revealed" up to date. That list is kept in the content
 * folder, so it goes live with the commit of the content.
 *
 * The list is an extra. When it can't be worked out it stays as it is, and the
 * publish goes on: the build takes only ids of notes players get from it.
 */
import path from "node:path";
import { REVEALED_RECORD } from "./build/revealedRecord";
import type { RunChild } from "./editor-publish/child";
import { contentFolder, readContent, type Content } from "./editor-publish/content";
import { fetchPublished, git, isRepo, PUBLISHED } from "./editor-publish/git";
import { publishedStores } from "./editor-publish/published";
import { recordReveals } from "./editor-publish/reveals";
import { tooBigFindings } from "./editor-publish/tooBig";

export interface PublishStart {
  /** Why it can't be published. */
  stop: string[];
  /** Put the list back as it was: the publish failed. */
  putBack: () => void;
}

const NOTHING: PublishStart = { stop: [], putBack: () => {} };

/** Whether what is published is this very content: nothing can be new. */
async function sameAsPublished(content: Content): Promise<boolean> {
  const { root, cfg } = content;
  if (!(await isRepo(root))) return false;
  await fetchPublished(root);
  const folder = contentFolder(root, cfg);
  const changed = await git(root, ["status", "--porcelain", "--", folder]);
  if (!changed.ok || changed.out !== "") return false;
  return (await git(root, ["diff", "--quiet", "HEAD", PUBLISHED, "--", folder])).ok;
}

export async function startPublish(
  root: string,
  configPath: string,
  { run, log = console.log }: { run?: RunChild; log?: (line: string) => void } = {},
): Promise<PublishStart> {
  const left = (why: string) => {
    log(`publish: "Recently revealed" stays as it is. ${why}`);
    return NOTHING;
  };
  let content: Content;
  try {
    content = readContent(root, configPath);
  } catch (e) {
    // The build says it with more words, and stops.
    return left(e instanceof Error ? e.message : String(e));
  }
  const stop = tooBigFindings(content).map((f) => `${f.message} (${f.detail})`);
  if (stop.length > 0) return { ...NOTHING, stop };
  try {
    if (await sameAsPublished(content)) return left("This content is what is published.");
    // Not the editor's own folder: its check may be running.
    const dir = path.join(root, ".local-atlas", "publish-command");
    const published = await publishedStores(content, dir, new AbortController().signal, run);
    if (published.ok === false) return left(published.why);
    if (published.behind) return left("This copy lacks changes that are published already.");
    const { changed, putBack } = recordReveals(content, published);
    if (changed) {
      const file = `${contentFolder(root, content.cfg)}/${REVEALED_RECORD}`;
      log(`publish: "Recently revealed" is brought up to date. Commit ${file} with the rest.`);
    }
    return { ...NOTHING, putBack };
  } catch (e) {
    return left(e instanceof Error ? e.message : String(e));
  }
}
