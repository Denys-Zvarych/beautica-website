#!/usr/bin/env node
// Phase 078: writes public/.well-known/apple-app-site-association from src/data/ios-app.json (prebuild).
// Empty teamId -> no file, and a stale one is removed (today's 404 stays). Malformed teamId -> throws (fails the build).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const BUNDLE_IDS = ["com.beautica.app", "com.beautica.app.staging"];
export const PATHS = ["/invite/accept*", "/bookings/*"]; // = the Android intent-filter paths (AndroidManifest.xml)
const TEAM_RE = /^[A-Z0-9]{10}$/;

/** Pure: the AASA object for a team id, or null when the id is empty. Throws on a malformed id. */
export function buildAasa(teamId) {
  if (teamId === undefined || teamId === null || teamId === "") return null;
  if (typeof teamId !== "string" || !TEAM_RE.test(teamId)) {
    throw new Error(`gen-aasa: teamId must be 10 uppercase letters/digits, got ${JSON.stringify(teamId)}`);
  }
  const ids = BUNDLE_IDS.map((b) => `${teamId}.${b}`);
  return {
    applinks: { details: [{ appIDs: ids, components: PATHS.map((p) => ({ "/": p })) }] },
    webcredentials: { apps: ids },
  };
}

/** Writes (or removes) <publicDir>/.well-known/apple-app-site-association. Returns the written path or null. */
export function generateAasa(teamId, publicDir) {
  const file = join(publicDir, ".well-known", "apple-app-site-association");
  const aasa = buildAasa(teamId);
  if (!aasa) {
    rmSync(file, { force: true });
    return null;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(aasa, null, 2) + "\n");
  return file;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const cfg = JSON.parse(readFileSync(join(root, "src/data/ios-app.json"), "utf8"));
  const out = generateAasa(cfg.teamId, join(root, "public"));
  console.log(out ? `gen-aasa: wrote ${out}` : "gen-aasa: teamId empty, no AASA file");
}
