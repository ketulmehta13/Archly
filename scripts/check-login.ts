/**
 * Diagnoses a sign-in problem for one account, using the app's own store and
 * password check:
 *
 *   npm run check-login -- you@example.com
 *
 * Prints which database is used, the stored account (never the hash), whether
 * any account field could block sign-in, then asks for the password (hidden,
 * never printed or logged) and says whether it matches. Pass --no-password to
 * skip that last step.
 */
import process from "node:process";
import { verifyPassword } from "../src/server/auth/password.ts";
import { hashSummary, loadEnv, normalizeEmail, openAccountStore, readHidden } from "./lib/account-store.ts";

loadEnv();
const args = process.argv.slice(2);
const emailArg = args.find((a) => !a.startsWith("--"));
if (!emailArg) {
  console.error("Usage: npm run check-login -- <email> [--no-password]");
  process.exit(1);
}
const email = normalizeEmail(emailArg);

const store = await openAccountStore().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

try {
  console.log(`Database: ${store.describe}`);
  console.log(`Looking up: ${email}`);
  const user = await store.findUser(email);
  if (!user) {
    const similar = await store.similarEmails(email);
    console.log(
      similar.length
        ? `No exact match, but these stored emails differ only in case or spaces: ${similar.join(", ")}`
        : "No account with this email in this database.",
    );
    console.log(
      "If the account exists in another database (for example the live site's MongoDB), set MONGODB_URI " +
        "(and MONGODB_DB if the URI has no database name) in .env.local to that database and run this again.",
    );
    process.exitCode = 1;
  } else {
    console.log("\nStored account");
    console.log(`  id:           ${user.id}`);
    console.log(`  email:        ${user.email}`);
    console.log(`  name:         ${user.name ?? "(missing)"}`);
    console.log(`  created:      ${user.createdAt ? new Date(user.createdAt).toISOString() : "(missing)"}`);
    console.log(`  password:     ${hashSummary(user.passwordHash)}`);
    const extra = Object.keys(user.extra);
    console.log(`  other fields: ${extra.length ? extra.join(", ") : "none"}`);

    const workspaces = await store.workspacesOf(user.id);
    console.log("\nSign-in checks");
    console.log(`  workspace:     ${workspaces.length ? workspaces.join("; ") : "none yet (created automatically on first visit to Projects)"}`);
    for (const [field, meaning] of [
      ["emailVerified", "verified"],
      ["status", "active"],
      ["plan", "free"],
    ] as const) {
      const value = user.extra[field];
      console.log(
        `  ${(field + ":").padEnd(14)} ${value === undefined ? `not set → treated as ${meaning}` : JSON.stringify(value)}`,
      );
    }
    console.log("  sign-in route:  checks the email and password only; none of the fields above can block it");
    if (!user.passwordHash?.startsWith("scrypt$")) console.log("  The stored password hash is missing or not in the app's format.");

    if (!args.includes("--no-password")) {
      const password = await readHidden("\nPassword to test (hidden): ");
      const ok = user.passwordHash ? await verifyPassword(password, user.passwordHash) : false;
      console.log(ok ? "Password matches: sign-in will succeed." : "Password does NOT match the stored hash.");
      if (!ok) console.log(`Set a new one with: npm run reset-password -- ${email}`);
      if (!ok) process.exitCode = 2;
    }
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await store.close();
}
