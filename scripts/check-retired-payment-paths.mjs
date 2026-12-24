import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const retired = [
  "confirm-deposit", "create-virtual-account", "deposit-funds", "initialize-marketplace-payment",
  "initiate-topup", "marketplace-payment-webhook", "my-withdrawal-level", "payment-webhook",
  "payout-webhook", "payout-banks", "reconcile-deposits", "reconcile-withdrawals",
  "refresh-withdrawal", "request-withdrawal", "set-transporter-payout", "verify-payout-account",
];
const roots = ["src", "supabase/functions"];
const violations = [];

async function scan(root, current = root) {
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const file = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      await scan(root, file);
      continue;
    }
    if (!entry.isFile() || !/\.(?:ts|tsx|js|jsx)$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
    const source = await readFile(file, "utf8");
    for (const slug of retired) {
      const escaped = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const invoke = new RegExp(`(?:functions\\.invoke\\s*\\(\\s*["'`]${escaped}["'`]|/functions/v1/${escaped})`);
      if (invoke.test(source)) violations.push(`${file}: runtime reference to retired function ${slug}`);
    }
  }
}

for (const root of roots) await scan(root);
if (violations.length) {
  console.error("Retired payment/wallet Edge Function references remain:");
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}
console.log(`No runtime references to ${retired.length} retired Paystack/wallet functions remain.`);
