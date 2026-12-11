import { createHash, randomBytes } from "node:crypto";
import type { Db, TokenKind } from "@/server/db/types";

/**
 * One-time tokens for password resets and email verification. The secret goes
 * to the user (in a link); only its SHA-256 is stored, as the record id. A new
 * token replaces any older one of the same kind, and consuming one deletes
 * them all, so every link works once.
 */

export const TOKEN_TTL_MS: Record<TokenKind, number> = {
  reset: 60 * 60_000,
  verify: 7 * 24 * 60 * 60_000,
};

const digest = (secret: string) => createHash("sha256").update(secret).digest("base64url");

export async function issueToken(db: Db, userId: string, kind: TokenKind, now = Date.now()): Promise<string> {
  const secret = randomBytes(32).toString("base64url");
  await db.tokens.deleteMany({ userId, kind });
  await db.tokens.insert({ id: digest(secret), userId, kind, expiresAt: now + TOKEN_TTL_MS[kind], createdAt: now });
  return secret;
}

/** The user id the token was issued to, or null when it is unknown, of another kind or expired. Single use. */
export async function consumeToken(db: Db, secret: string, kind: TokenKind, now = Date.now()): Promise<string | null> {
  if (!secret || secret.length > 200) return null;
  const token = await db.tokens.findOne({ id: digest(secret) });
  if (!token || token.kind !== kind) return null;
  await db.tokens.deleteMany({ userId: token.userId, kind });
  return token.expiresAt > now ? token.userId : null;
}
