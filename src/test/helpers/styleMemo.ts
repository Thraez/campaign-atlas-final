/**
 * Makes jsdom's `getComputedStyle` affordable, with the same answers.
 *
 * `getByRole` asks for the style of every element it passes, and for each one
 * jsdom matches its whole default stylesheet (120 rules) against that element
 * and against every element around it: more than half of the time of an editor
 * page test. Here the rules that match an element are remembered until
 * anything in its document changes, which jsdom counts itself.
 *
 * Not seen: a style that hangs on what no attribute says (`:hover`,
 * `:checked`), when only that changes. No test has such a stylesheet.
 */
import { createRequire } from "node:module";

type Rule = object;
interface Sheet {
  cssRules: Rule[];
}
/** jsdom's own side of an element. */
interface Impl {
  parentNode: Impl | null;
  /** Goes up with each change of an attribute or a child, in it or under it. */
  _version: number;
  _ownerDocument: { styleSheets: { _list: Sheet[] }; _lastFocusedElement: Impl | null };
}
interface Known {
  version: number;
  focused: Impl | null;
  sheets: [Sheet, number][];
  rules: Map<Impl, Rule[]>;
}

export function rememberStyles(): void {
  const jsdom = createRequire(import.meta.url)("jsdom/lib/jsdom/living/helpers/style-rules.js") as {
    forEachMatchingSheetRuleOfElement(el: Impl, handle: (rule: Rule) => void): void;
  };
  const byRoot = new WeakMap<Impl, Known>();

  /** What is known about the tree `el` is in, as it is now. */
  function knownOf(el: Impl): Known {
    let root = el;
    while (root.parentNode) root = root.parentNode;
    if (typeof root._version !== "number") throw new Error("jsdom changed: see styleMemo.ts");
    const { styleSheets, _lastFocusedElement: focused } = el._ownerDocument;
    const sheets = styleSheets._list;
    const k = byRoot.get(root);
    if (
      k?.version === root._version &&
      k.focused === focused &&
      k.sheets.length === sheets.length &&
      k.sheets.every(([s, n], i) => s === sheets[i] && n === s.cssRules.length)
    ) {
      return k;
    }
    const fresh: Known = {
      version: root._version,
      focused,
      sheets: sheets.map((s) => [s, s.cssRules.length]),
      rules: new Map(),
    };
    byRoot.set(root, fresh);
    return fresh;
  }

  const match = jsdom.forEachMatchingSheetRuleOfElement;
  jsdom.forEachMatchingSheetRuleOfElement = (el, handle) => {
    const { rules } = knownOf(el);
    let found = rules.get(el);
    if (!found) {
      const all: Rule[] = [];
      match(el, (rule) => all.push(rule));
      rules.set(el, (found = all));
    }
    found.forEach(handle);
  };
}
