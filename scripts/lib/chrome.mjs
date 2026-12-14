// One Chrome/Chromium lookup for the Playwright / Lighthouse scripts: the first env var that is set wins (CHROME_PATH, then CHROMIUM_PATH),
// else the first candidate that exists on disk. Each script keeps its own candidate order (Linux paths + the macOS app path).
import { existsSync } from "node:fs";

export const findChrome = (candidates, { env = process.env, exists = existsSync, envKeys = ["CHROME_PATH", "CHROMIUM_PATH"] } = {}) => {
  for (const k of envKeys) if (env[k] !== undefined) return env[k];
  return candidates.find(exists);
};
