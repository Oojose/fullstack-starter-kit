/** §29: distinguish error kinds instead of a blanket "Something went wrong." */
export class RepositoryError extends Error {
  constructor(message: string, public kind: "network" | "auth" | "authorization" | "validation" | "business" | "not_configured" = "network") {
    super(message);
  }
}

export function notConfiguredError(what: string) {
  return new RepositoryError(`${what} isn't connected in this environment yet.`, "not_configured");
}
