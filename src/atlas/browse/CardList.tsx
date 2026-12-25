/**
 * One letter's cards on Browse. In a big atlas (R-68) the cards far down the
 * page are left out until the reader scrolls near them: thousands of cards at
 * once took seconds to show. A card once shown stays. Atlases of up to
 * `EAGER_CARDS` notes get every card without scrolling, so the browser's own
 * search finds them: the first `FIRST_CARDS` with the page, the rest a part at a
 * time after it, for all at once held up a phone for a second (R-108).
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Entity } from "@/atlas/content/schema";

/** Cards at the top of the page that come without scrolling. */
export const EAGER_CARDS = 300;
/** Of those, the ones that come with the page: more than a tall screen holds. */
export const FIRST_CARDS = 24;
const CHUNK = 30;
/** One column on a phone, else two. `heightOf` counts on it. */
export const CARD_GRID = "grid grid-cols-1 sm:grid-cols-2 gap-2";

/** Parts of the page waiting for their turn, and the timer that runs them one by one. */
const waiting = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Run `show` when those before it have had their turn; the browser is free in between. */
function inTurn(show: () => void): () => void {
  waiting.add(show);
  const next = () => {
    const [first] = waiting;
    waiting.delete(first);
    timer = waiting.size > 0 ? setTimeout(next) : undefined;
    first();
  };
  timer ??= setTimeout(next);
  return () => {
    waiting.delete(show);
    if (waiting.size > 0) return;
    clearTimeout(timer);
    timer = undefined;
  };
}

export function CardList({
  list,
  before,
  card,
  height = () => 78,
}: {
  list: Entity[];
  /** How many cards the letters above hold. */
  before: number;
  card: (e: Entity) => ReactNode;
  /** About how tall an entry's card will be. */
  height?: (e: Entity) => number;
}) {
  const chunks: Entity[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) chunks.push(list.slice(i, i + CHUNK));
  return (
    <div className="space-y-2">
      {chunks.map((chunk, i) => (
        <Chunk
          key={chunk[0].id}
          list={chunk}
          first={before + i * CHUNK < FIRST_CARDS}
          eager={before + i * CHUNK < EAGER_CARDS}
          card={card}
          height={height}
        />
      ))}
    </div>
  );
}

function Chunk({
  list,
  first,
  eager,
  card,
  height,
}: {
  list: Entity[];
  /** Comes with the page. */
  first: boolean;
  /** Comes by itself, in its turn. */
  eager: boolean;
  card: (e: Entity) => ReactNode;
  height: (e: Entity) => number;
}) {
  const [near, setNear] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const shown = first || near;
  useEffect(() => {
    if (shown || !holder.current) return;
    if (eager) return inTurn(() => setNear(true));
    const seen = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      {
        root: holder.current.closest("[data-radix-scroll-area-viewport]"),
        rootMargin: "1000px 0px",
      },
    );
    seen.observe(holder.current);
    return () => seen.disconnect();
  }, [shown, eager]);
  if (shown) return <div className={CARD_GRID}>{list.map(card)}</div>;
  return (
    <div
      ref={holder}
      className="h-[--one-column] sm:h-[--two-columns]"
      style={
        {
          "--one-column": `${heightOf(list, 1, height)}px`,
          "--two-columns": `${heightOf(list, 2, height)}px`,
        } as CSSProperties
      }
    />
  );
}

/** About how tall the cards will be, so the scrollbar hardly moves when they come. */
function heightOf(list: Entity[], columns: number, height: (e: Entity) => number): number {
  let sum = -8;
  for (let i = 0; i < list.length; i += columns) {
    sum += Math.max(...list.slice(i, i + columns).map(height)) + 8;
  }
  return sum;
}
