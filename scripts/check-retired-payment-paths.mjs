import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const retired = [
  "confirm-deposit", "create-virtual-account", "deposit-funds", "initialize-marketplace-payment",
  "initiate-topup", "marketplace-payment-webhook", "my-withdrawal-level", "payment-webhook",
  "payout-webhook", "payout-banks", "reconcile-deposits", "reconcile-withdrawals",
  "refresh-withdrawal", "request-withdrawal", "set-transporter-payout", "verify-payout-account",
];
const retiredSymbols = ["walletRepository", "LegacyBalanceSummary", "startTopUp", "requestWithdrawal", "refreshWithdrawal", "withdrawalLevel", "getVirtualAccount", "requestVirtualAccount"];
const retiredModules = ["_shared/paymentProvider", "_shared/dvaDeposit", "_shared/dvaProvision", "_shared/virtualAccount", "@/shared/paymentProvider", "_shared/withdrawalSettle", "_shared/payoutEngine", "_shared/payout"];
const roots = ["src", "supabase/functions"];
const violations = [];

async function scan(current) {
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const file = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      await scan(file);
      continue;
    }
    if (!entry.isFile() || !/\.(?:ts|tsx|js|jsx)$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
    const source = await readFile(file, "utf8");
    for (const slug of retired) {
      const wrappers = ["functions.invoke", "invokeOrderFn", "invokeFn"];
      const called = wrappers.some((wrapper) =>
        source.includes(wrapper + '("' + slug + '"') || source.includes(wrapper + "('" + slug + "'"));
      if (called || source.includes("/functions/v1/" + slug)) violations.push(file + ": runtime reference to retired function " + slug);
    }
    for (const symbol of retiredSymbols) {
      if (source.includes(symbol)) violations.push(file + ": runtime reference to retired wallet symbol " + symbol);
    }
    for (const modulePath of retiredModules) {
      if (source.includes(modulePath)) violations.push(file + ": runtime import of retired Paystack module " + modulePath);
    }
  }
}

for (const root of roots) await scan(root);
if (violations.length) {
  console.error("Retired payment/wallet Edge Function references remain:");
  for (const violation of violations) console.error("- " + violation);
  process.exit(1);
}
console.log("No runtime references to " + retired.length + " retired Paystack/wallet functions remain.");
