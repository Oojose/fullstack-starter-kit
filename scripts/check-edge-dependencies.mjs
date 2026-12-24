import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = "supabase/functions";
const files = [];

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== "node_modules") {
      walk(path);
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      files.push(path);
    }
  }
}

walk(root);
const failures = [];

for (const file of files) {
  const source = readFileSync(file, "utf8");
  if (/https:\/\/esm\.sh\//.test(source)) {
    failures.push(
      file + ": remote esm.sh import is not pinned through Deno npm resolution",
    );
  }
  if (source.includes("npm:@supabase/supabase-js@2.45.0")) {
    failures.push(file + ": Supabase JS SDK must be aligned to 2.118.0");
  }
  if (/npm:[^"'\s]+@latest/.test(source)) {
    failures.push(file + ": floating npm @latest specifier is not allowed");
  }
}

if (failures.length) {
  console.error(
    "Edge dependency audit failed:\n" +
      failures.map((x) => " - " + x).join("\n"),
  );
  process.exit(1);
}

console.log(
  "Edge dependency audit passed (" +
    files.length +
    " TypeScript/JavaScript files scanned).",
);
