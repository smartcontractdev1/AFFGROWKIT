import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(desktopRoot, "..");

export function installerName(version) {
  return `AffGrowKit_${version}_x64-setup.exe`;
}

export function manifestFor({ version, notes, pubDate, signature }) {
  return {
    version,
    notes,
    pub_date: pubDate,
    platforms: {
      "windows-x86_64": {
        signature,
        url: `https://affgrowkit.com/download/${installerName(version)}`,
      },
    },
  };
}

export function publishRelease({
  version,
  notes,
  pubDate,
  installerPath,
  signaturePath,
  downloadDir,
  updatesDir,
}) {
  const signature = readFileSync(signaturePath, "utf8").trim();
  if (!signature) {
    throw new Error(`Signature file is empty: ${signaturePath}`);
  }
  const manifest = manifestFor({ version, notes, pubDate, signature });
  mkdirSync(downloadDir, { recursive: true });
  mkdirSync(updatesDir, { recursive: true });
  copyFileSync(installerPath, join(downloadDir, installerName(version)));
  writeFileSync(
    join(updatesDir, "latest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return manifest;
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function readVersion() {
  const config = JSON.parse(
    readFileSync(join(desktopRoot, "src-tauri", "tauri.conf.json"), "utf8"),
  );
  if (!config.version) {
    throw new Error("tauri.conf.json has no version.");
  }
  return config.version;
}

function main() {
  const version = readVersion();
  const notes = argValue("--notes") || `AffGrowKit ${version}`;
  const installerPath = join(
    desktopRoot,
    "src-tauri",
    "target",
    "release",
    "bundle",
    "nsis",
    installerName(version),
  );
  const signaturePath = `${installerPath}.sig`;
  try {
    readFileSync(signaturePath);
  } catch {
    console.error(
      `Missing ${signaturePath}. Build a signed installer first. This script only reads the .sig file.`,
    );
    process.exit(1);
  }
  publishRelease({
    version,
    notes,
    pubDate: new Date().toISOString(),
    installerPath,
    signaturePath,
    downloadDir: join(repoRoot, "website", "download"),
    updatesDir: join(repoRoot, "website", "updates"),
  });
  console.log(
    `Wrote website/updates/latest.json and website/download/${installerName(version)}`,
  );
}

const entry = process.argv[1];
if (entry && resolve(entry) === fileURLToPath(import.meta.url)) {
  main();
}
