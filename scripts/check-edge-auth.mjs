import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = "supabase/functions";
const configLines = readFileSync("supabase/config.toml", "utf8").split(/\r?\n/);
const sections = new Map();
let current = null;

for (const line of configLines) {
  const match = line.match(/^\[functions\.([^\]]+)\]$/);
  if (match) {
    current = match[1];
    sections.set(current, []);
  } else if (current) {
    sections.get(current).push(line);
  }
}

const guarded = [
  "getCallerId",
  "requireServiceRole",
  "requireCronSecret",
  "isValidCronRequest",
  "handleWebhook",
  "verifyWebhookSignature",
  "verifyMetaSignature",
  "constantTimeEqual",
  "hmacSha256Hex",
  "timingSafeEqual",
  "verifyTelegramSecret",
  "verify_cron_secret",
  "PAYSTACK_RETIRED_NOOP",
  "RETIRED_FAIL_CLOSED",
];
const failures = [];
const folders = readdirSync(root, { withFileTypes: true }).filter(
  (entry) =>
    entry.isDirectory() && entry.name !== "_shared" && entry.name !== "tests" && entry.name !== "node_modules",
);

for (const folder of folders) {
  const slug = folder.name;
  const lines = sections.get(slug);
  if (!lines) {
    failures.push(slug + ": missing explicit verify_jwt configuration");
    continue;
  }

  const setting = lines
    .join("\n")
    .match(/^\s*verify_jwt\s*=\s*(true|false)\s*$/m);
  if (!setting) {
    failures.push(slug + ": verify_jwt must be explicitly true or false");
    continue;
  }

  const source = readFileSync(join(root, slug, "index.ts"), "utf8");
  if (!guarded.some((marker) => source.includes(marker))) {
    failures.push(
      slug +
        ": no approved caller, service-role, cron, signature, or retired fail-closed guard was found",
    );
  }
}

if (failures.length) {
  console.error(
    "Edge Function authentication audit failed:\n" +
      failures.map((x) => " - " + x).join("\n"),
  );
  process.exit(1);
}

console.log(
  "Edge Function authentication audit passed (" +
    folders.length +
    " functions; explicit gateway JWT policy; guarded JWT exemptions).",
);
