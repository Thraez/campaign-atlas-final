/** What the editor shows when there is no atlas it can open, by why. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ATLAS_GONE, NO_ATLAS_YET } from "../../../scripts/atlas/devRoutes";
import { BROKEN_FILES } from "../store";
import { BrokenAtlas } from "./BrokenAtlas";
import { StartScreen } from "./StartScreen";

export function CantOpen({
  code,
  message,
  onOpen,
}: {
  code?: string;
  message: string;
  onOpen: () => Promise<void>;
}) {
  const [anew, setAnew] = useState(false);
  if (code === NO_ATLAS_YET || anew) return <StartScreen onStarted={onOpen} />;
  if (code === BROKEN_FILES) return <BrokenAtlas message={message} onOpen={onOpen} />;
  return (
    <main className="flex h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-display text-xl">The editor can&apos;t open the atlas</h1>
      <p className="max-w-prose text-sm text-muted-foreground">{message}</p>
      <Button onClick={() => void onOpen()}>Try again</Button>
      {code === ATLAS_GONE && (
        <Button variant="ghost" onClick={() => setAnew(true)}>
          Start a new, empty atlas instead
        </Button>
      )}
    </main>
  );
}
