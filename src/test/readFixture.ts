import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Read a repository fixture using a path relative to src/test, independent of Vite's transformed import.meta.url. */
export function readFixture(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), "src/test", relativePath), "utf8");
}
