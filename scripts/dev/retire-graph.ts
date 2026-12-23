/**
 * What goes when a page is retired (R-70). Reads the real import graph instead of file names.
 *
 *   npx tsx scripts/dev/retire-graph.ts --cut src/pages/AtlasPlacementEditor.tsx
 *
 * --cut <file>    a file that will be deleted. Repeat it for more files.
 * --root <dir>    a checkout to read. Repeat it for branches that are not merged yet: a file
 *                 stays when any of them still uses it. Default: this folder.
 * --json          print the whole result as JSON.
 *
 * It starts at everything that runs (the app, package.json scripts, the Vite, Vitest and ESLint
 * settings), pretends the cut files are gone, and prints:
 * - files that nothing running reaches any more
 * - exports in files that stay, whose only users go
 * - tests that import a file that goes: "whole" when they use nothing else from the project,
 *   "part" when they also use something that stays (read those by hand)
 *
 * Type-only imports count, because the type check needs the file. A test never keeps a file.
 * It only reads: it changes nothing. Delete it with the last step of R-70.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

export interface Edge {
  to: string;
  /** Names used from the file. "*" is all of them. */
  names: string[];
}

export interface RetireResult {
  goes: string[];
  /** Reached by nothing even before the cut. */
  deadAlready: string[];
  exportsUnused: Record<string, string[]>;
  testsWhole: string[];
  testsPart: Record<string, string[]>;
}

const CONFIG_FILES = ["vite.config.ts", "vitest.config.ts", "tailwind.config.ts"];
const EXTENSIONS = ["", ".ts", ".tsx", ".mjs", "/index.ts", "/index.tsx"];
const isTest = (file: string) => /\.(test|spec)\.tsx?$/.test(file) || file.startsWith("src/test/");

function resolveFile(files: ReadonlySet<string>, from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith(".")) base = path.posix.join(path.posix.dirname(from), spec);
  else if (/^\/?(src|scripts)\//.test(spec)) base = spec.replace(/^\//, "");
  else base = `src/${spec}`; // a guard test joins "atlas/x.ts" to src/
  const bases = [base, base.replace(/\.js$/, "")];
  for (const b of bases) for (const e of EXTENSIONS) if (files.has(b + e)) return b + e;
  return null;
}

/** Every project file a source text uses, with the names it takes. */
export function edgesOf(file: string, text: string, files: ReadonlySet<string>): Edge[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const edges: Edge[] = [];
  const add = (spec: string, names: string[]) => {
    const to = resolveFile(files, file, spec);
    if (to && to !== file) edges.push({ to, names });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const names: string[] = [];
      const clause = node.importClause;
      if (clause?.name) names.push("default");
      const bound = clause?.namedBindings;
      if (bound && ts.isNamespaceImport(bound)) names.push("*");
      if (bound && ts.isNamedImports(bound))
        for (const el of bound.elements) names.push((el.propertyName ?? el.name).text);
      add(node.moduleSpecifier.text, names);
      return;
    }
    if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.exportClause;
        const names =
          clause && ts.isNamedExports(clause)
            ? clause.elements.map((el) => (el.propertyName ?? el.name).text)
            : ["*"];
        add(node.moduleSpecifier.text, names);
      }
      return;
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      const lit = node.argument.literal;
      if (ts.isStringLiteral(lit)) add(lit.text, ["*"]);
    } else if (ts.isStringLiteralLike(node)) {
      // import("..."), vi.mock("..."), and a script started by its path.
      const call = ts.isCallExpression(node.parent) ? node.parent : null;
      const dynamic = call?.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (dynamic || /^@\/|^[\w-]+\/[\w./-]+\.(ts|tsx|mjs)$/.test(node.text))
        add(node.text, dynamic ? ["*"] : []);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return edges;
}

/** Names a file declares with `export`. */
function exportsOf(file: string, text: string): string[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const names: string[] = [];
  for (const st of source.statements) {
    if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
      names.push(...st.exportClause.elements.map((el) => el.name.text));
      continue;
    }
    const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) : undefined;
    if (!mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) names.push("default");
    else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name)) names.push(d.name.text);
    } else if ("name" in st && st.name) names.push((st.name as ts.Identifier).text);
  }
  return names;
}

export interface Tree {
  /** Repo path to source text. */
  files: Map<string, string>;
  /** Where running code starts. */
  entries: string[];
}

export function readTree(root: string): Tree {
  const files = new Map<string, string>();
  const walk = (rel: string) => {
    for (const e of readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const next = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(next);
      else if (/\.(ts|tsx|mjs)$/.test(e.name))
        files.set(next, readFileSync(path.join(root, next), "utf8"));
    }
  };
  walk("src");
  walk("scripts");
  const entries = ["src/main.tsx"];
  for (const c of CONFIG_FILES)
    if (existsSync(path.join(root, c)) && statSync(path.join(root, c)).isFile()) {
      files.set(c, readFileSync(path.join(root, c), "utf8"));
      entries.push(c);
    }
  const pkg = readFileSync(path.join(root, "package.json"), "utf8");
  for (const m of pkg.matchAll(/scripts\/[\w./-]+\.(?:ts|mjs)/g)) entries.push(m[0]);
  for (const f of files.keys()) if (f.endsWith(".d.ts")) entries.push(f);
  return { files, entries: [...new Set(entries)].filter((f) => files.has(f)) };
}

function graphOf(tree: Tree): Map<string, Edge[]> {
  const names = new Set(tree.files.keys());
  return new Map([...tree.files].map(([f, text]) => [f, edgesOf(f, text, names)]));
}

function reach(graph: Map<string, Edge[]>, entries: string[], cut: ReadonlySet<string>) {
  const seen = new Set(entries.filter((e) => !cut.has(e)));
  const queue = [...seen];
  for (let f = queue.pop(); f; f = queue.pop())
    for (const { to } of graph.get(f) ?? [])
      if (!seen.has(to) && !cut.has(to) && !isTest(to)) {
        seen.add(to);
        queue.push(to);
      }
  return seen;
}

/** The first tree is the one that will be changed; the others can only keep files. */
export function retire(trees: Tree[], cutFiles: string[]): RetireResult {
  const cut = new Set(cutFiles);
  const graphs = trees.map(graphOf);
  const kept = new Set(trees.flatMap((t, i) => [...reach(graphs[i], t.entries, cut)]));
  const before = reach(graphs[0], trees[0].entries, new Set());
  const source = [...trees[0].files.keys()].filter((f) => !isTest(f));
  const gone = new Set(source.filter((f) => !kept.has(f) && (before.has(f) || cut.has(f))));

  const usedAfter = new Map<string, Set<string>>();
  const usedBefore = new Map<string, Set<string>>();
  const note = (map: typeof usedAfter, e: Edge) => {
    if (!map.has(e.to)) map.set(e.to, new Set());
    for (const n of e.names) map.get(e.to)!.add(n);
  };
  graphs.forEach((graph, i) => {
    for (const [from, edges] of graph) {
      if (isTest(from)) continue;
      for (const e of edges) {
        if (kept.has(from)) note(usedAfter, e);
        else if (i === 0 && gone.has(from)) note(usedBefore, e);
      }
    }
  });
  const exportsUnused: Record<string, string[]> = {};
  for (const f of source) {
    if (!kept.has(f)) continue;
    const after = usedAfter.get(f) ?? new Set();
    if (after.has("*")) continue;
    const old = usedBefore.get(f) ?? new Set();
    const names = exportsOf(f, trees[0].files.get(f)!).filter((n) => old.has(n) && !after.has(n));
    if (names.length > 0) exportsUnused[f] = names;
  }

  const testsWhole: string[] = [];
  const testsPart: Record<string, string[]> = {};
  for (const [f, edges] of graphs[0]) {
    if (!isTest(f)) continue;
    const goneUsed = [...new Set(edges.map((e) => e.to).filter((to) => gone.has(to)))];
    if (goneUsed.length === 0) continue;
    const usesKept = edges.some((e) => !gone.has(e.to) && !isTest(e.to) && e.names.length > 0);
    // A helper that only names such a file, such as a list of paths, needs an edit.
    const onlyNames = !edges.some((e) => gone.has(e.to) && e.names.length > 0);
    if (usesKept || (onlyNames && f.startsWith("src/test/helpers/")))
      testsPart[f] = goneUsed.sort();
    else testsWhole.push(f);
  }
  return {
    goes: [...gone].sort(),
    deadAlready: source.filter((f) => !kept.has(f) && !gone.has(f)).sort(),
    exportsUnused,
    testsWhole: testsWhole.sort(),
    testsPart,
  };
}

function main(argv: string[]) {
  const cut: string[] = [];
  const roots: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--cut" && argv[i + 1]) cut.push(argv[++i].split("\\").join("/"));
    else if (argv[i] === "--root" && argv[i + 1]) roots.push(argv[++i]);
    else if (argv[i] !== "--json") throw new Error(`Unknown or incomplete option: ${argv[i]}`);
  }
  if (cut.length === 0) throw new Error("Name at least one file with --cut.");
  const trees = (roots.length > 0 ? roots : ["."]).map(readTree);
  for (const c of cut) if (!trees[0].files.has(c)) throw new Error(`No such file: ${c}`);
  const result = retire(trees, cut);
  if (argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const lines = (f: string) => trees[0].files.get(f)!.split("\n").length;
  const total = result.goes.reduce((n, f) => n + lines(f), 0);
  console.log(`Files that go: ${result.goes.length} (${total} lines)`);
  for (const f of result.goes) console.log(`  ${f} (${lines(f)})`);
  console.log(`\nReached by nothing today already: ${result.deadAlready.length}`);
  for (const f of result.deadAlready) console.log(`  ${f}`);
  console.log(`\nExports only the old code uses, in files that stay:`);
  for (const [f, n] of Object.entries(result.exportsUnused)) console.log(`  ${f}: ${n.join(", ")}`);
  console.log(`\nTests that go whole: ${result.testsWhole.length}`);
  for (const f of result.testsWhole) console.log(`  ${f}`);
  console.log(`\nTests to read by hand: ${Object.keys(result.testsPart).length}`);
  for (const [f, n] of Object.entries(result.testsPart)) console.log(`  ${f}\n    ${n.join(", ")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
