import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const cliPackage = require("@tauri-apps/cli/package.json");
const bin = cliPackage.bin.tauri;
const cliPath = require.resolve(`@tauri-apps/cli/${bin}`);
const args = process.argv.slice(2);
const env = { ...process.env };
const keyPath = env.TAURI_SIGNING_PRIVATE_KEY_PATH;
if (keyPath && !env.TAURI_SIGNING_PRIVATE_KEY) {
  try {
    env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(keyPath, "utf8");
  } catch {
    console.error(
      "Could not read TAURI_SIGNING_PRIVATE_KEY_PATH. The path value was not printed.",
    );
    process.exit(1);
  }
}
if (args[0] === "build" && env.AFFGROWKIT_SKIP_UPDATER_SIGN === "1") {
  args.push(
    "--config",
    JSON.stringify({ bundle: { createUpdaterArtifacts: false } }),
  );
}
const result = spawnSync(process.execPath, [cliPath, ...args], {
  stdio: "inherit",
  env,
});
process.exit(result.status ?? 1);
