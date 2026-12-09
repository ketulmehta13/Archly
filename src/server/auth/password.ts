import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { ScryptOptions } from "node:crypto";

/** scrypt password hashing (node:crypto, no native deps). Format: scrypt$N$r$p$salt$hash. */

const PARAMS = { N: 16384, r: 8, p: 1 };
const KEY_LEN = 64;

function derive(password: string, salt: Buffer, o: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, KEY_LEN, { ...o, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const N = Number(n);
  // Refuse absurd cost parameters from a tampered record.
  if (!(N >= 1024 && N <= 1 << 17) || Number(r) !== 8 || Number(p) !== 1) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await derive(password, Buffer.from(salt, "base64url"), { N, r: 8, p: 1 });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** Used when the email is unknown, so failed logins take the same time either way. */
export const DUMMY_HASH = `scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$${Buffer.alloc(KEY_LEN).toString("base64url")}`;
