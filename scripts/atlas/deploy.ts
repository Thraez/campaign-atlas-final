#!/usr/bin/env tsx
/**
 * `npm run atlas:deploy -- <check|placeholder|closed|send> --campaign <id> [--config <file>]`
 * (H-01): one campaign's scanned site to its private address. Run by hand, or by
 * the "Send a private site" workflow, which also starts only by hand. The steps
 * are in `private-hosting/deploy.ts`, the owner's guide in `docs/PRIVATE-HOSTING.md`.
 * Exit 2: refused, nothing is wrong with the tool. Exit 1: something failed.
 */
import { accountFrom, wranglerUpload } from "./private-hosting/cloudflare.js";
import { deploy, parseDeployArgs } from "./private-hosting/deploy.js";
import { DeployRefusal } from "./private-hosting/sites.js";

async function main(): Promise<number> {
  try {
    await deploy(parseDeployArgs(process.argv.slice(2)), process.cwd(), {
      account: () => accountFrom(process.env),
      upload: (account) => wranglerUpload(account, process.env),
      fetch,
      log: (line) => console.log(`deploy: ${line}`),
    });
    return 0;
  } catch (e) {
    const refused = e instanceof DeployRefusal;
    console.error(`deploy: ${refused ? "refused. " : ""}${(e as Error).message}`);
    return refused ? 2 : 1;
  }
}

// Not process.exit: a fetch may still be closing its sockets (Node on Windows aborts then).
void main().then((code) => {
  process.exitCode = code;
});
