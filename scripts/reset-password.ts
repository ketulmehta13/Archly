/**
 * Sets a new password for an account:
 *
 *   npm run reset-password -- you@example.com
 *
 * Asks for the new password twice (hidden, never printed or logged), hashes it
 * with the app's own hashPassword and stores it in the same database the app
 * uses: MongoDB when MONGODB_URI is set (in the environment, .env.local or
 * .env; database from MONGODB_DB, the URI path, or "draftdb"), otherwise the
 * development JSON file in ./.data. Then reads the account back and checks the
 * new password against it with verifyPassword.
 *
 * Stop `npm run dev` before resetting an account in the JSON file: the dev
 * server keeps that file in memory and would write its own copy back.
 */
import process from "node:process";
import { hashPassword, verifyPassword } from "../src/server/auth/password.ts";
import { loadEnv, normalizeEmail, openAccountStore, readHidden } from "./lib/account-store.ts";

loadEnv();
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const args = process.argv.slice(2);
if (args.length !== 1 || !args[0]) fail("Usage: npm run reset-password -- <email>   (the password is asked for, hidden)");
const email = normalizeEmail(args[0]!);

const store = await openAccountStore().catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)));
try {
  console.log(`Database: ${store.describe}`);
  const user = await store.findUser(email);
  if (!user)
    fail(
      `No account with the email ${email} in this database.\n` +
        "If it exists in another database (for example the live site's MongoDB), set MONGODB_URI (and MONGODB_DB " +
        "if the URI has no database name) in .env.local to that database and run this again.",
    );

  const password = await readHidden(`New password for ${user!.email} (hidden): `);
  if (password.length < 8 || password.length > 200) fail("The password must be 8 to 200 characters.");
  const again = await readHidden("Type it again: ");
  if (again !== password) fail("The two passwords are different. Nothing was changed.");

  await store.setPasswordHash(user!.id, await hashPassword(password));
  const saved = await store.findUser(email);
  if (!saved?.passwordHash || !(await verifyPassword(password, saved.passwordHash)))
    fail("The password was written but does not verify on read-back. Check the database and try again.");
  console.log(`Password updated and verified for ${email}. You can sign in now.`);
  if (store.describe.startsWith("JSON file")) console.log("Restart `npm run dev` if it is running.");
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await store.close();
}
