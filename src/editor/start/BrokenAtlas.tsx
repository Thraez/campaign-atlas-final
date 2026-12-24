/**
 * The first screen when the atlas's own files can't be read (R-97): which file,
 * the line and why, and the way back. Nothing is written until the DM asks.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { whenWords } from "../history/words";
import { Hint, Problem } from "../panels/fields";
import { rescueApi, type RescueReply } from "./rescueApi";

/** `message`: what the editor said, for when the server can't tell more. */
export function BrokenAtlas({ message, onOpen }: { message: string; onOpen: () => Promise<void> }) {
  const [found, setFound] = useState<RescueReply | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const look = useCallback(async () => {
    try {
      setFound(await rescueApi.look());
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => void look(), [look, message]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      await look();
    }
    setBusy(false);
  };
  const back = found?.back;
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-2xl space-y-5">
        <h1 className="font-display text-2xl">The editor can&apos;t open the atlas</h1>
        <p className="text-sm text-muted-foreground">
          Something in its files can&apos;t be read. That can happen when a computer stops while it
          saves, or when a git merge isn&apos;t finished. Nothing was changed, and nothing is saved
          over these files.
        </p>
        {found ? (
          <ul aria-label="Files that can't be read" className="space-y-2">
            {found.broken.map((b) => (
              <li key={b.file} className="rounded border border-destructive bg-destructive/20 p-3">
                <p className="break-all font-mono text-sm">
                  {b.file}
                  {b.line && `, line ${b.line}`}
                </p>
                <p className="break-words text-sm">{b.why[0].toUpperCase() + b.why.slice(1)}.</p>
              </li>
            ))}
          </ul>
        ) : (
          <Problem>{message}</Problem>
        )}
        {back && (
          <section aria-label="Put back" className="space-y-3 rounded border bg-card p-4">
            <p className="text-sm">
              The editor kept an earlier version that can be read, from{" "}
              <strong>{whenWords(new Date(back.at), new Date())}</strong>. Putting it back changes
              only:
            </p>
            <ul className="list-disc pl-5 text-sm">
              {back.files.map((f) => (
                <li key={f.path} className="break-all">
                  {f.path}
                  {f.goes && " (goes away, it wasn't there then)"}
                </li>
              ))}
            </ul>
            <Hint>
              What you changed in {back.files.length === 1 ? "that file" : "those files"} after that
              moment is lost, also who may see something. Check that before you publish. The files
              as they are now are kept in .atlas-backups/put-aside.
            </Hint>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const aside = await rescueApi.putBack(back);
                  await onOpen();
                  toast.success(`Put back. The files as they were are in ${aside}.`);
                })
              }
            >
              Put back
            </Button>
          </section>
        )}
        {found && !back && (
          <p className="text-sm">
            The editor has no earlier version of this that can be read. Put the file right in a text
            editor, or unpack a backup: &quot;npm run atlas:restore&quot; shows the ones you have.
          </p>
        )}
        {problem && <Problem>{problem}</Problem>}
        <div className="space-y-1">
          <Button
            variant={back ? "secondary" : "default"}
            disabled={busy}
            onClick={() => void run(onOpen)}
          >
            Try again
          </Button>
          <Hint>If you put the file right yourself, in a text editor or in git.</Hint>
        </div>
      </div>
    </main>
  );
}
