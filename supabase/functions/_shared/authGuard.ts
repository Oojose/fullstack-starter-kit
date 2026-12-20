export type AuthUserLookup = {
  getUser: () => Promise<{
    data: { user: { id: string } | null };
    error: unknown;
  }>;
};

/** Returns an identity only when Supabase Auth has validated the bearer token. */
export async function authenticatedUserId(auth: AuthUserLookup): Promise<string | null> {
  const { data, error } = await auth.getUser();
  if (error || !data.user?.id) return null;
  return data.user.id;
}
