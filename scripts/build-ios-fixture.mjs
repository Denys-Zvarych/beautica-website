#!/usr/bin/env node
// Phase 078 (W3/W5): builds the site with a FIXTURE teamId + appStoreId into dist-ios-fixture/, so the configured-iOS branch
// (App Store link, AASA file) is testable without Apple values. Nothing tracked is touched: the fixture config lives in a temp file
// (astro.config.mjs aliases src/data/ios-app.json to it via BEAUTICA_IOS_APP_CONFIG) and the AASA is written into dist-ios-fixture only,
// never into public/. The adapter repoints .wrangler/deploy/config.json at the last build, so its previous content is put back (or the
// file removed) afterwards, also when the build fails. Not covered: SIGKILL (the pointer stays on the fixture until the next
// `npm run build`) and concurrent runs (they share dist-ios-fixture/ and that pointer; run one at a time).
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateAasa } from "./gen-aasa.mjs";

export const FIXTURE = { teamId: "FIXTURE123", appStoreId: "1234567890" };
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Builds the fixture site. Returns the exit status (0 = ok). */
export function buildIosFixture({ stdio = "inherit" } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "ios-fixture-"));
  const deployCfg = join(root, ".wrangler", "deploy", "config.json");
  const before = existsSync(deployCfg) ? readFileSync(deployCfg) : null;
  try {
    const cfg = join(tmp, "ios-app.json");
    writeFileSync(cfg, JSON.stringify(FIXTURE, null, 2) + "\n");
    const out = join(root, "dist-ios-fixture");
    rmSync(out, { recursive: true, force: true });
    const r = spawnSync(process.execPath, ["node_modules/astro/bin/astro.mjs", "build", "--outDir", "dist-ios-fixture"], {
      cwd: root,
      stdio,
      env: { ...process.env, BEAUTICA_IOS_APP_CONFIG: cfg, BEAUTICA_IOS_FIXTURE_BUILD: "1" },
    });
    if (r.status !== 0) return r.status ?? 1;
    generateAasa(FIXTURE.teamId, join(out, "client"));
    return 0;
  } finally {
    if (before === null) rmSync(deployCfg, { force: true });
    else writeFileSync(deployCfg, before);
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(buildIosFixture());
