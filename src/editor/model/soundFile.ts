/** The sound file a DM means by what they typed (R-72). */

export type TypedSound = { src: string } | { problem: string };

const bare = (src: string) => src.replace(/^audio\//i, "");
const stem = (file: string) => file.replace(/\.[^.]*$/, "");

/** `known`: the world's files, as `audio/x.ogg`. The folder, the ending and capitals may be left out. */
export function typedSound(typed: string, known: readonly string[]): TypedSound {
  const text = typed.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    return /^https:\/\/[^\s/]+\/\S+$/i.test(text)
      ? { src: text }
      : { problem: "A web address must begin with https:// and lead to a file." };
  }
  const name = bare(text.replaceAll("\\", "/")).toLowerCase();
  const named = known.filter((k) => bare(k).toLowerCase() === name);
  const found =
    named.length > 0 ? named : known.filter((k) => stem(bare(k)).toLowerCase() === name);
  if (found.length === 1) return { src: found[0] };
  return {
    problem:
      found.length > 1
        ? `There is more than one: ${found.map(bare).join(", ")}. Type the ending too.`
        : `There is no sound file called "${text}" in this world's audio folder. Nothing was changed.`,
  };
}
