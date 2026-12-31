import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getStorage } from "@/lib/safeStorage";

const KEY = "atlas:phone-welcome-closed";

/**
 * A new player's first words on a phone or a tablet (below 1024 px), where the reading panel's welcome
 * (ReadingPanelWelcome) has no room. The viewer shows it on the ocean until a
 * place has been read; closed once, it stays closed on this device.
 */
export function PhoneWelcome({ name, onStart }: { name: string; onStart: () => void }) {
  const [closed, setClosed] = useState(() => getStorage()?.getItem(KEY) === "1");
  if (closed) return null;
  const close = () => {
    try {
      getStorage()?.setItem(KEY, "1");
    } catch {
      // A full store: it only comes back next time.
    }
    setClosed(true);
  };
  return (
    <section
      aria-label="Welcome"
      className="atlas-welcome atlas-notice max-h-[45vh] w-full max-w-sm space-y-3 overflow-y-auto rounded-lg border bg-background/95 p-4 shadow-md"
    >
      <div className="space-y-1">
        <h2 className="font-display text-lg text-primary">{name}</h2>
        <p className="text-sm text-foreground">
          Tap a map to go in. Tap a pin to read about the place.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          className="atlas-phone-target h-auto max-w-full whitespace-normal"
          size="sm"
          onClick={onStart}
        >
          Take me somewhere
        </Button>
        <Button className="atlas-phone-target" size="sm" variant="secondary" onClick={close}>
          Look around
        </Button>
      </div>
    </section>
  );
}
