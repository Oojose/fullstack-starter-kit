/** Country-aware phone and address validation. The database holds the authoritative country configuration; this is the in-app twin. */
export interface CountryRule { iso2: string; phoneCode: string; phonePattern: RegExp; postalPattern?: RegExp; requiredAddressFields: string[] }
export const COUNTRY_RULES: Record<string, CountryRule> = {
  NG: { iso2: "NG", phoneCode: "234", phonePattern: /^[789][01][0-9]{8}$/, requiredAddressFields: ["line1", "city", "state"] },
  GH: { iso2: "GH", phoneCode: "233", phonePattern: /^[235][0-9]{8}$/, requiredAddressFields: ["line1", "city", "region"] },
  KE: { iso2: "KE", phoneCode: "254", phonePattern: /^[17][0-9]{8}$/, postalPattern: /^[0-9]{5}$/, requiredAddressFields: ["line1", "city", "county"] },
  ZA: { iso2: "ZA", phoneCode: "27", phonePattern: /^[1-8][0-9]{8}$/, postalPattern: /^[0-9]{4}$/, requiredAddressFields: ["line1", "city", "province", "postal"] },
  GB: { iso2: "GB", phoneCode: "44", phonePattern: /^[1-9][0-9]{9}$/, postalPattern: /^[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}$/, requiredAddressFields: ["line1", "city", "postal"] },
};
/** Accepts national format with spaces/dashes, and strips a leading country code or trunk zero. */
export function normalizePhone(country: string, input: string): string | null {
  const rule = COUNTRY_RULES[country]; if (!rule) return null;
  let d = input.replace(/[^0-9+]/g, "");
  if (d.startsWith("+")) { d = d.slice(1); if (!d.startsWith(rule.phoneCode)) return null; d = d.slice(rule.phoneCode.length); }
  else if (d.startsWith("00" + rule.phoneCode)) d = d.slice(2 + rule.phoneCode.length);
  else if (d.startsWith("0")) d = d.slice(1);
  return rule.phonePattern.test(d) ? `+${rule.phoneCode}${d}` : null;
}
export function addressProblems(country: string, a: Record<string, string | undefined>): string[] {
  const rule = COUNTRY_RULES[country]; if (!rule) return ["This country is not available yet."];
  const p = rule.requiredAddressFields.filter((f) => !a[f]?.trim()).map((f) => `${f} is required`);
  if (rule.postalPattern && a.postal && !rule.postalPattern.test(a.postal.trim())) p.push("postal code is not valid");
  return p;
}
