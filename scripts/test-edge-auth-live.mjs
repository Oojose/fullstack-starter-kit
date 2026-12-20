import { readFileSync } from "node:fs";

const projectUrl = process.env.SUPABASE_URL ?? "https://lsiijedcrbutnelurynw.supabase.co";
const anonKey = process.env.SUPABASE_ANON_KEY;
if (!anonKey) {
  console.error("SUPABASE_ANON_KEY is required for live unauthenticated Edge Function checks.");
  process.exit(1);
}

const config = readFileSync("supabase/config.toml", "utf8");
const functions = [...config.matchAll(/^\[functions\.([^\]]+)\]\s*\n([\s\S]*?)(?=^\[|$(?![\s\S]))/gm)]
  .filter((match) => /^verify_jwt\s*=\s*false\s*$/m.test(match[2]))
  .map((match) => match[1]);

if (functions.length === 0) {
  console.log("No Edge Functions with gateway JWT verification disabled.");
  process.exit(0);
}

const failures = [];
for (const name of functions) {
  const response = await fetch(`${projectUrl}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  const allowed = [401, 403, 410];
  if (!allowed.includes(response.status)) {
    const body = (await response.text()).slice(0, 180);
    failures.push(`${name}: unauthenticated POST returned ${response.status}; expected 401, 403 or retired 410. ${body}`);
  } else {
    console.log(`PASS ${name}: unauthenticated POST rejected with ${response.status}`);
  }
}
if (failures.length) {
  for (const failure of failures) console.error(`::error::${failure}`);
  process.exit(1);
}
