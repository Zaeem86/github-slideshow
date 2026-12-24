import { createHash, randomBytes } from "node:crypto";

/** A one-time link token. Only its SHA-256 hash is stored, so a database leak does not expose usable links. */
export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Tokens are 43 base64url characters; anything else is not worth a database lookup. */
export const isTokenShape = (s: string) => /^[A-Za-z0-9_-]{43}$/.test(s);
