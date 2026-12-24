import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

async function snapshot(root, current = root, files = new Map()) {
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) await snapshot(root, absolute, files);
    else if (entry.isFile() && !["deno.json", "deno.jsonc", "deno.lock", "import_map.json"].includes(entry.name)) {
      const relative = path.relative(root, absolute).split(path.sep).join("/");
      const digest = createHash("sha256").update(await readFile(absolute)).digest("hex");
      files.set(relative, digest);
    }
  }
  return files;
}

const [sourceDir, deployedDir] = process.argv.slice(2);
if (!sourceDir || !deployedDir) {
  console.error("Usage: node scripts/verify-edge-function-parity.mjs <source-functions-dir> <deployed-functions-dir>");
  process.exit(2);
}

const [source, deployed] = await Promise.all([snapshot(sourceDir), snapshot(deployedDir)]);
const paths = [...new Set([...source.keys(), ...deployed.keys()])].sort();
const differences = paths.filter((file) => source.get(file) !== deployed.get(file));
if (differences.length) {
  console.error("Deployed Edge Function source does not match the approved repository source:");
  for (const file of differences) {
    const state = !source.has(file) ? "deployed-only" : !deployed.has(file) ? "missing-from-deployment" : "content-mismatch";
    console.error(`- ${state}: ${file}`);
  }
  process.exit(1);
}
console.log(`Verified ${source.size} deployed Edge Function source files match the checked-out commit.`);
