import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { manifestFor, publishRelease } from "./release-manifest.mjs";

describe("release manifest", () => {
  it("builds a Tauri v2 static manifest from the signature text", () => {
    expect(
      manifestFor({
        version: "0.2.0",
        notes: "Fixes",
        pubDate: "2027-01-02T00:00:00.000Z",
        signature: "sig-body",
      }),
    ).toEqual({
      version: "0.2.0",
      notes: "Fixes",
      pub_date: "2027-01-02T00:00:00.000Z",
      platforms: {
        "windows-x86_64": {
          signature: "sig-body",
          url: "https://affgrowkit.com/download/AffGrowKit_0.2.0_x64-setup.exe",
        },
      },
    });
  });

  it("copies the installer and writes latest.json without reading a private key", () => {
    const root = mkdtempSync(join(tmpdir(), "agk-manifest-"));
    const installer = join(root, "AffGrowKit_0.2.0_x64-setup.exe");
    const signature = join(root, "AffGrowKit_0.2.0_x64-setup.exe.sig");
    writeFileSync(installer, "installer-bytes");
    writeFileSync(signature, "  signed-line \n");
    const downloadDir = join(root, "download");
    const updatesDir = join(root, "updates");
    publishRelease({
      version: "0.2.0",
      notes: "Fixes",
      pubDate: "2027-01-02T00:00:00.000Z",
      installerPath: installer,
      signaturePath: signature,
      downloadDir,
      updatesDir,
    });
    expect(readFileSync(join(downloadDir, "AffGrowKit_0.2.0_x64-setup.exe"), "utf8")).toBe(
      "installer-bytes",
    );
    const manifest = JSON.parse(readFileSync(join(updatesDir, "latest.json"), "utf8"));
    expect(manifest.platforms["windows-x86_64"].signature).toBe("signed-line");
    const source = readFileSync(join(process.cwd(), "scripts", "release-manifest.mjs"), "utf8");
    expect(source.includes("TAURI_SIGNING_PRIVATE_KEY")).toBe(false);
  });
});
