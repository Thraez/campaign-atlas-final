// Locates markdown code regions (fenced code blocks and inline code spans) in raw
// markdown text so wikilink/embed tokenizers can skip substitution inside them —
// text that merely *shows* `[[Link]]` / `![[embed]]` syntax must stay literal.

export interface CodeRange {
  start: number;
  end: number;
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})/;
// An inline span ends with its paragraph: it never crosses a blank line, as in
// markdown-it, so a stray backtick can't turn the prose after it into "code".
// It closes on a run of exactly as many backticks as opened it.
const INLINE_SPAN_RE = /(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)/g;

export function findCodeRanges(text: string): CodeRange[] {
  const ranges: CodeRange[] = [];
  const lines = text.split("\n");
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }

  // Inline spans only between the fences: a backtick in one closes nothing outside it.
  const addInlineSpans = (from: number, to: number) => {
    for (const m of text.slice(from, to).matchAll(INLINE_SPAN_RE)) {
      ranges.push({ start: from + m.index, end: from + m.index + m[0].length });
    }
  };

  let i = 0;
  let proseStart = 0;
  while (i < lines.length) {
    const open = FENCE_OPEN_RE.exec(lines[i]);
    if (open) {
      const fenceChar = open[1][0] === "`" ? "`" : "~";
      const fenceLen = open[1].length;
      const closeRe = new RegExp(`^ {0,3}[${fenceChar}]{${fenceLen},}[ \\t]*$`);
      let j = i + 1;
      while (j < lines.length && !closeRe.test(lines[j])) j++;
      const endLineIdx = j < lines.length ? j : lines.length - 1;
      const end = lineStarts[endLineIdx] + lines[endLineIdx].length;
      addInlineSpans(proseStart, lineStarts[i]);
      ranges.push({ start: lineStarts[i], end });
      proseStart = end;
      i = j + 1;
      continue;
    }
    i++;
  }
  addInlineSpans(proseStart, text.length);
  return ranges;
}

export function isInsideCodeRange(idx: number, ranges: CodeRange[]): boolean {
  return ranges.some((r) => idx >= r.start && idx < r.end);
}

/** Like `text.replace(regex, replacer)`, but leaves matches inside a fenced code
 *  block or inline code span untouched (returns the original matched text for them). */
export function replaceOutsideCode(
  text: string,
  regex: RegExp,
  replacer: (...args: unknown[]) => string
): string {
  const ranges = findCodeRanges(text);
  if (ranges.length === 0) return text.replace(regex, replacer);
  return text.replace(regex, (...args: unknown[]) => {
    const offset = args[args.length - 2] as number;
    if (isInsideCodeRange(offset, ranges)) return args[0] as string;
    return replacer(...args);
  });
}
