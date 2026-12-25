/**
 * A name with case, dashes, underscores and runs of spaces folded away. An accent counts the same
 * apart from its letter, as a Mac may write it in a file name, or as one with it (R-106).
 */
export function looseNameKey(name: string): string {
  return name
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, " ")
    .trim();
}
