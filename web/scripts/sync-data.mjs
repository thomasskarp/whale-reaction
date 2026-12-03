import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(webRoot, "..");
const targetRoot = path.join(webRoot, "src", "repo-data");

const DATA_FILES = [
  "events.json",
  "markets.json",
  "perps-cohort-frozen.json",
  "candidates.json",
];

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function syncIfPresent() {
  const srcDataDir = path.join(repoRoot, "data");
  const srcProofsDir = path.join(repoRoot, "proofs");
  const dstDataDir = path.join(targetRoot, "data");
  const dstProofsDir = path.join(targetRoot, "proofs");

  ensureDir(dstDataDir);
  ensureDir(dstProofsDir);

  if (fs.existsSync(srcDataDir)) {
    for (const file of DATA_FILES) {
      const from = path.join(srcDataDir, file);
      const to = path.join(dstDataDir, file);
      if (fs.existsSync(from)) {
        fs.copyFileSync(from, to);
      }
    }
  }

  if (fs.existsSync(srcProofsDir)) {
    const existingDst = new Set(
      fs.existsSync(dstProofsDir)
        ? fs.readdirSync(dstProofsDir).filter((f) => f.endsWith(".json"))
        : [],
    );
    const currentSrc = fs
      .readdirSync(srcProofsDir)
      .filter((f) => f.endsWith(".json"));

    for (const file of currentSrc) {
      fs.copyFileSync(
        path.join(srcProofsDir, file),
        path.join(dstProofsDir, file),
      );
      existingDst.delete(file);
    }
    // Remove stale proof files only when syncing from repoRoot/proofs
    for (const stale of existingDst) {
      fs.unlinkSync(path.join(dstProofsDir, stale));
    }
  }
}

syncIfPresent();
