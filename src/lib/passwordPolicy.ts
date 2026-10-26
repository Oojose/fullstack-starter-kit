export const MIN_PASSWORD_LENGTH = 10;
/** One rule, shown to the person and enforced before anything is sent. Supabase Auth applies its own policy as well. */
export function passwordProblem(pw: string, confirm: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return "Include at least one letter and one number.";
  if (pw !== confirm) return "The two passwords don't match.";
  return null;
}
