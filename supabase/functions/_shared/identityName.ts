export const normalizeIdentityName = (value: unknown): string =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");

export const identityNameMatches = (profileName: unknown, verifiedName: unknown): boolean => {
  const profile = normalizeIdentityName(profileName);
  const verified = normalizeIdentityName(verifiedName);
  return Boolean(profile && verified && profile === verified);
};
