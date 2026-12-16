/**
 * Facts the policy pages state. Change them HERE, in one place.
 * `reviewed` stays false until a Nigerian lawyer has read the Terms, Privacy and Funds policies; while false each page says it is a draft.
 */
export const LEGAL = {
  product: "TES",
  version: "2026-12-16",
  effective: "16 December 2026",
  reviewed: false,
  governingLaw: "the laws of the Federal Republic of Nigeria",   // confirm with counsel
  minimumAge: 18,
} as const;
