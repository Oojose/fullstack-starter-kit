import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = "supabase/functions";
const config = readFileSync("supabase/config.toml", "utf8");
const guarded = [
  "getCallerId", "requireServiceRole", "requireCronSecret", "handleWebhook",
  "verifyWebhookSignature", "verifyMetaSignature", "constantTimeEqual",
  "hmacSha256Hex", "timingSafeEqual", "verifyTelegramSecret", "verify_cron_secret",
];
const failures = [];
const folders = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== "_shared");
for (const folder of folders) {
  const slug = folder.name;
  const section = config.match(new RegExp(String.raw`\\[functions\\.${slug}\\]([\\s\\S]*?)(?=\\n\\[functions\\.|$)`));
  if (!section) {
    failures.push(`${slug}: missing explicit verify_jwt configuration`);
    continue;
  }
  const setting = section[1].match(/^\\s*verify_jwt\\s*=\\s*(true|false)\\s*$/m);
  if (!setting) {
    failures.push(`${slug}: verify_jwt must be explicitly true or false`);
    continue;
  }
  if (setting[1] === "false") {
    const source = readFileSync(join(root, slug, "index.ts"), "utf8");
    if (!guarded.some((marker) => source.includes(marker))) {
      failures.push(`${slug}: verify_jwt=false but no approved caller/secret/signature guard was found`);
    }
  }
}
if (failures.length) {
  console.error("Edge Function authentication audit failed:\\n" + failures.map((x) => " - " + x).join("\\n"));
  process.exit(1);
}
console.log(`Edge Function authentication audit passed (${folders.length} functions; explicit gateway JWT policy; guarded JWT exemptions).`);
