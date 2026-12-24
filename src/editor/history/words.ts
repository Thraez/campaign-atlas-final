/** Times and lists in words, for the "Earlier versions" panel. */
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]; // prettier-ignore

const two = (n: number) => String(n).padStart(2, "0");

/** "Today 14:10", "Yesterday 09:05", "Tue 16 Dec, 19:04"; with the year when it is another one. */
export function whenWords(at: Date, now: Date): string {
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const day = dayWords(at, now);
  return day === "Today" || day === "Yesterday" ? `${day} ${time}` : `${day}, ${time}`;
}

function dayWords(at: Date, now: Date): string {
  const daysAgo = (n: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - n).toDateString();
  if (at.toDateString() === daysAgo(0)) return "Today";
  if (at.toDateString() === daysAgo(1)) return "Yesterday";
  const year = at.getFullYear() === now.getFullYear() ? "" : ` ${at.getFullYear()}`;
  return `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}${year}`;
}

/** In the order they come, one group for each day. */
export function byDay<V extends { at: string }>(versions: readonly V[], now: Date) {
  const days = new Map<string, V[]>();
  for (const v of versions) {
    const day = dayWords(new Date(v.at), now);
    days.set(day, [...(days.get(day) ?? []), v]);
  }
  return [...days].map(([day, of]) => ({ day, versions: of }));
}

/** `part`: only some of the files are kept. */
export function differsWords(count: number, part = false): string {
  if (part) {
    return count === 1
      ? "1 file is kept, and it is different now"
      : `${count} files are kept, and they are different now`;
  }
  if (count === 0) return "The same as now";
  return count === 1 ? "1 thing is different now" : `${count} things are different now`;
}

/** "A", "A and B", "A, B and C". */
export const listWords = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
