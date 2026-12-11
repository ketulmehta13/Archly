/**
 * Gives an account access to the admin console (/admin):
 *
 *   npm run make-admin -- you@example.com
 *   npm run make-admin -- you@example.com --remove   (takes it away again)
 *
 * Writes to the same database the app uses: MongoDB when MONGODB_URI is set
 * (in the environment, .env.local or .env; database from MONGODB_DB, the URI
 * path, or "draftdb"), otherwise the development JSON file in ./.data.
 * The person must sign out and in again, or just reload, to see the Admin link.
 *
 * Stop `npm run dev` before changing an account in the JSON file: the dev
 * server keeps that file in memory and would write its own copy back.
 */
import process from "node:process";
import { loadEnv, normalizeEmail, openAccountStore } from "./lib/account-store.ts";

loadEnv();
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const args = process.argv.slice(2);
const remove = args.includes("--remove");
const emails = args.filter((a) => !a.startsWith("--"));
if (emails.length !== 1 || !emails[0]) fail("Usage: npm run make-admin -- <email> [--remove]");
const email = normalizeEmail(emails[0]!);

const store = await openAccountStore().catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)));
try {
  console.log(`Database: ${store.describe}`);
  const user = await store.findUser(email);
  if (!user) fail(`No account with the email ${email} in this database. Sign up first, then run this again.`);
  const wasAdmin = user!.extra.role === "admin";
  if (wasAdmin === !remove) {
    console.log(`${email} ${remove ? "is not an admin" : "is already an admin"}. Nothing changed.`);
  } else {
    // Admins can always reach their own account, so mark the email verified too.
    await store.setFields(user!.id, remove ? { role: "user" } : { role: "admin", emailVerified: true });
    const saved = await store.findUser(email);
    if ((saved?.extra.role === "admin") === remove) fail("The change was written but doesn't read back. Check the database.");
    console.log(remove ? `${email} is no longer an admin.` : `${email} is now an admin. Open /admin after signing in.`);
    if (store.describe.startsWith("JSON file")) console.log("Restart `npm run dev` if it is running.");
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await store.close();
}
