/**
 * `npm run atlas:migrate-v2` (R-20): migrate the content root from schema v1
 * to v2 (ADR-0003), or back with `--down`, into a separate folder.
 *
 *   atlas:migrate-v2                      print the plan; write nothing (dry run)
 *   atlas:migrate-v2 --dry-run            the same
 *   atlas:migrate-v2 --out <dir>          check, then write the migrated tree to <dir>
 *   atlas:migrate-v2 --down --out <dir>   check, then write the v2 -> v1 tree to <dir>
 *   atlas:migrate-v2 --check              build both and compare the player output
 *   --config <file>                       the atlas config (default atlas.config.json), here or
 *                                         in an unpacked backup, with that one's pictures
 *
 * `--down --out` also puts the pictures only the world's folder has into
 * `public/`, where v1 looks; never over a file, and none that only the DM sees.
 *
 * It never writes to the content root or the vault: `--out` must be a new or
 * empty folder outside both, and is written only when the check passes.
 * Replacing the content root with the copy is a separate, manual
 * step (ADR-0003 "Versions").
 */
import fs from "node:fs";
import path from "node:path";
import {
  checkMigration,
  checkMigrationDown,
  planDown,
  readConfig,
  type CheckResult,
} from "./migrate/checkMigration";
import {
  MigrationRefused,
  checkOutDir,
  guardedFolders,
  planMigrateDown,
  planMigrateUp,
  writeMigration,
  writeToPublic,
  type MigrationPlan,
} from "./migrate/migrateV2";

interface Args {
  out?: string;
  dryRun: boolean;
  down: boolean;
  check: boolean;
  config: string;
}

function parseArgs(argv: string[]): Args {
  const a: Args = {
    dryRun: false,
    down: false,
    check: false,
    config: "atlas.config.json",
  };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--out") a.out = argv[++i];
    else if (v.startsWith("--out=")) a.out = v.slice(6);
    else if (v === "--dry-run") a.dryRun = true;
    else if (v === "--down") a.down = true;
    else if (v === "--check") a.check = true;
    else if (v === "--config") a.config = argv[++i];
    else if (v.startsWith("--config=")) a.config = v.slice(9);
    else throw new MigrationRefused([`unknown argument "${v}"`]);
  }
  if (a.out === "") throw new MigrationRefused(["--out needs a folder"]);
  return a;
}

function printPlan(plan: MigrationPlan, wrote: string | null): void {
  console.log(`\natlas:migrate-v2 (${plan.direction === "up" ? "v1 -> v2" : "v2 -> v1"})`);
  for (const s of plan.summary) console.log(`  ${s}`);
  if (!plan.alreadyDone) {
    console.log(`\n  new or changed files:`);
    for (const f of plan.changed) console.log(`    ${f}`);
  }
  if (plan.warnings.length > 0) {
    console.log(`\n  warnings (${plan.warnings.length}):`);
    for (const w of plan.warnings) console.log(`    ! ${w}`);
  }
  console.log(
    wrote ? `\n  wrote ${plan.files.size} files to ${wrote}\n` : `\n  dry run: nothing written\n`,
  );
}

function section(title: string, lines: string[] | undefined): void {
  if (!lines) return;
  console.log(
    `  ${title}: ${lines.length === 0 ? "no difference" : `${lines.length} difference(s)`}`,
  );
  for (const l of lines) console.log(`    - ${l}`);
}

function printCheck(title: string, r: Pick<CheckResult, "ok" | "warnings" | "failures">): void {
  console.log(`\n${title}`);
  for (const w of r.warnings) console.log(`  ! ${w}`);
  for (const f of r.failures) console.log(`  x ${f}`);
}

/** Run the check for this direction and print it; true (down: with the plan it checked) when it passed. */
async function runCheck(
  args: Args,
  root: string,
  configPath: string,
): Promise<MigrationPlan | boolean> {
  if (args.down) {
    const r = await checkMigrationDown({ root, configPath });
    printCheck("atlas:migrate-v2 --down check", r);
    // Without both builds nothing was compared.
    const compared = r.failures.length === 0 ? r.player : undefined;
    section("player output, v2 original (campaign main) vs v1 down-migrated", compared);
    console.log(r.ok ? "\n  check passed\n" : "\n  check FAILED\n");
    return r.ok && r.plan;
  }
  const r = await checkMigration({
    root,
    configPath,
    roundTrip: true,
  });
  printCheck("atlas:migrate-v2 --check", r);
  section("player output, v1 original vs v2 migrated (campaign main)", r.player);
  section("DM build, items missing from the migrated", r.dmMissing);
  section("player output, v1 original vs v1 round trip", r.roundTrip);
  console.log(r.ok ? "\n  check passed\n" : "\n  check FAILED\n");
  return r.ok;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const cwd = process.cwd();
  const configPath = path.resolve(cwd, args.config);
  // An unpacked backup (R-97) has its own pictures beside its config.
  const beside = path.dirname(configPath);
  const root = fs.existsSync(path.join(beside, "public/atlas/assets")) ? beside : cwd;
  if (args.check) return (await runCheck(args, root, configPath)) ? 0 : 1;
  const config = readConfig(configPath);
  const contentRoot = path.resolve(path.dirname(configPath), config.contentRoot);
  const guarded = args.out ? guardedFolders(cwd) : [];
  const opts = {
    contentRoot,
    config,
    root,
    publicDir: path.join(root, "public"),
  };
  const out = args.dryRun || !args.out ? undefined : path.resolve(cwd, args.out);
  // Refuse a bad --out before the work, so a dry run says so too.
  if (args.out) checkOutDir(path.resolve(cwd, args.out), contentRoot, guarded);
  let plan: MigrationPlan;
  if (!args.down) plan = planMigrateUp(opts);
  else if (out)
    plan = planMigrateDown(opts); // the check below makes the one to write
  else {
    const down = await planDown({ root, configPath });
    plan = down.plan;
    plan.warnings.push(...down.failures);
  }
  if (out && !plan.alreadyDone) {
    // Written only when the check passes: same plan, built and compared first.
    const checked = await runCheck(args, root, configPath);
    if (!checked) {
      throw new MigrationRefused(["the check failed (above); --out was not written"]);
    }
    if (checked !== true) plan = checked;
    writeMigration(plan, out, contentRoot, guarded);
    writeToPublic(plan, opts.publicDir);
    printPlan(plan, out);
  } else {
    printPlan(plan, null);
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    if (e instanceof MigrationRefused) {
      console.error(`\n${e.message}\n`);
      process.exit(2);
    }
    console.error(e);
    process.exit(1);
  },
);
