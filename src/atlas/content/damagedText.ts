/**
 * A text file that something else left half done (R-97): a git merge that was
 * not finished, or a file whose words a stopped computer replaced by zeros.
 * Such a file can still look readable, so every reader asks here first.
 */
export interface Damage {
  /** Counted from 1. */
  line: number;
  why: string;
}

/** What is wrong with the text as a whole, or null. */
export function damageIn(text: string): Damage | null {
  const zero = text.indexOf("\0");
  if (zero >= 0) {
    return {
      line: lineAt(text, zero),
      why: "the file is damaged: its text was replaced by zeros, as when a computer stops while it saves",
    };
  }
  // What git writes stands at the start of a line, and is followed by a name.
  const mark = text.includes("<<<<<<<") ? /^<{7}(?: |\r?$)/m.exec(text) : null;
  if (!mark) return null;
  return {
    line: lineAt(text, mark.index),
    why: 'it holds two versions from a git merge, between "<<<<<<<" and ">>>>>>>". Keep one of them and take the marks out',
  };
}

const lineAt = (text: string, at: number) => text.slice(0, at).split("\n").length;
