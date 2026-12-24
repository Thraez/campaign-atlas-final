/** A name with case, dashes, underscores and runs of spaces folded away. */
export function looseNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, " ")
    .trim();
}
