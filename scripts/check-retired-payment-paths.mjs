import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

const retired = [
  "confirm-deposit", "create-virtual-account", "deposit-funds", "initialize-marketplace-payment",
  "initiate-topup", "marketplace-payment-webhook", "my-withdrawal-level", "payment-webhook",
  "payout-webhook", "payout-banks", "reconcile-deposits", "reconcile-withdrawals",
  "refresh-withdrawal", "request-withdrawal", "set-transporter-payout", "verify-payout-account",
];
const retiredSymbols = ["walletRepository", "LegacyBalanceSummary", "startTopUp", "requestWithdrawal", "refreshWithdrawal", "getVirtualAccount", "requestVirtualAccount", "tryAutoPayout", "autoPayout", "TransporterPayoutPanel", "payoutStatusText", "order_transporter_payout", "Historical account balances", "TES wallet deposits and withdrawals have been retired",
  "wallet_summary",
  "payment_ops_overview",
  "deposit_decide",
  "deposit_list_held",
  "deposit_reconciliation",
  "admin_list_withdrawals",
  "admin_list_withdrawal_structuring_flags",
  "admin_resolve_withdrawal_structuring_flag",
  "my_withdrawal_tier_facts",
  "paystack_subaccount_code",
  "paystack_subaccount_verified_at",
  "paystack_reference",
  "agent_payout_withdrawal_id",
  "agent_payout_note",
  "auto_payout_config"
];
const retiredModules = ["_shared/paymentProvider", "_shared/dvaDeposit", "_shared/dvaProvision", "_shared/virtualAccount", "@/shared/paymentProvider", "_shared/withdrawalSettle", "_shared/payoutEngine", "_shared/payout", "_shared/autoPayout", "_shared/autoPayoutRules", "@/shared/autoPayoutRules", "@/features/wallet"];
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
    if (file.replaceAll("\\\\", "/").endsWith("/src/integrations/supabase/types.ts") || file.replaceAll("\\\\", "/").endsWith("/supabase/types.ts")) continue;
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
for (const retiredPath of ["src/features/wallet", "src/lib/repositories/wallet.ts", "src/shared/paymentProvider.ts", "src/shared/payout.ts", "src/shared/payoutEngine.ts"]) {
  try {
    await stat(retiredPath);
    violations.push(retiredPath + ": retired wallet/payment source path still exists");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
for (const slug of retired) {
  try {
    await stat(path.join("supabase/functions", slug));
    violations.push("supabase/functions/" + slug + ": retired Edge Function folder still exists");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
const config = await readFile("supabase/config.toml", "utf8");
for (const slug of retired) {
  if (config.includes("[functions." + slug + "]")) {
    violations.push("supabase/config.toml: configuration remains for retired function " + slug);
  }
}
if (violations.length) {
  console.error("Retired payment/wallet Edge Function references remain:");
  for (const violation of violations) console.error("- " + violation);
  process.exit(1);
}
console.log("No runtime references to " + retired.length + " retired Paystack/wallet functions remain.");
