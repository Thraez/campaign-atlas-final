/**
 * Runs `scripts/build-atlas.ts` in-process with CLI-style arguments, the way
 * `tsx scripts/build-atlas.ts <args>` would from `cwd`, and hands back what
 * the spawned CLI used to: exit status and console output (code-retro 08).
 * Only `src/test/build-atlas-cli.test.ts` still spawns the real CLI.
 *
 * Callers should mark their file `// @vitest-environment node`.
 */
import { parseFlags, runBuild } from "../../../scripts/build-atlas";
import { captured } from "./inProcess";

export interface InProcessRun {
  status: number;
  stdout: string;
  stderr: string;
}

export async function runBuildCli(args: string[], cwd: string): Promise<InProcessRun> {
  const { result, out, err } = await captured(() => runBuild(parseFlags(args), cwd));
  if (!result.ok && result.error && !err.some((l) => l.includes(result.error!))) {
    err.push(result.error);
  }
  return { status: result.exitCode, stdout: out.join("\n") + "\n", stderr: err.join("\n") };
}
