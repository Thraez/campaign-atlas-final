/** Times and lists in words, for the "Earlier versions" panel. */
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]; // prettier-ignore

const two = (n: number) => String(n).padStart(2, "0");

/** "Today 14:10", "Yesterday 09:05", "Tue 16 Dec, 19:04"; with the year when it is another one. */
export function whenWords(at: Date, now: Date): string {
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const daysAgo = (n: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - n).toDateString();
  if (at.toDateString() === daysAgo(0)) return `Today ${time}`;
  if (at.toDateString() === daysAgo(1)) return `Yesterday ${time}`;
  const year = at.getFullYear() === now.getFullYear() ? "" : ` ${at.getFullYear()}`;
  return `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}${year}, ${time}`;
}

export function differsWords(count: number): string {
  if (count === 0) return "The same as now";
  return count === 1 ? "1 thing is different now" : `${count} things are different now`;
}

/** "A", "A and B", "A, B and C". */
export const listWords = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
