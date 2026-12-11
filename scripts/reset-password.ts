/**
 * Sets a new password for an account, for local recovery.
 *
 *   npm run reset-password -- you@example.com "new password"
 *
 * Uses the same database the app would: MongoDB when MONGODB_URI is set (in
 * the environment, .env.local or .env), otherwise the development JSON file
 * in ./.data. Stop `npm run dev` before running it against the JSON file (the
 * dev server keeps the file in memory and would write its own copy back).
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { hashPassword } from "../src/server/auth/password.ts";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // optional file
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [emailArg, password] = process.argv.slice(2);
if (!emailArg || !password) fail('Usage: npm run reset-password -- <email> "<new password>"');
if (password.length < 8 || password.length > 200) fail("The password must be 8 to 200 characters.");
const email = emailArg.trim().toLowerCase();

if ((process.env.ARCHLY_STORE ?? process.env.DRAFTDB_STORE) === "memory")
  fail("ARCHLY_STORE=memory keeps accounts in memory only: there is nothing on disk to reset.");

const passwordHash = await hashPassword(password);
const notFound = (where: string) =>
  fail(
    `No account with the email ${email} in ${where}.\n` +
      "If you created it on another deployment (e.g. the live site), that one uses a different database: " +
      "set MONGODB_URI in .env.local to that database to reset it there, or create a new local account.",
  );

const uri = process.env.MONGODB_URI;
if (uri) {
  const { default: mongoose } = await import("mongoose");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  try {
    const result = await mongoose.connection.collection("users").updateOne({ email }, { $set: { passwordHash } });
    if (result.matchedCount === 0) notFound("the MongoDB database (MONGODB_URI)");
  } finally {
    await mongoose.disconnect();
  }
  console.log(`Password updated for ${email} in MongoDB.`);
} else {
  const file = join(process.cwd(), ".data", "draftdb.json");
  let data: { users?: { email: string; passwordHash: string }[] };
  try {
    data = JSON.parse(await readFile(file, "utf8")) as typeof data;
  } catch {
    notFound(`${file} (the file does not exist yet)`);
  }
  const user = data.users?.find((u) => u.email === email);
  if (!user) notFound(file);
  user.passwordHash = passwordHash;
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data), "utf8");
  await rename(tmp, file);
  console.log(`Password updated for ${email} in ${file}. Restart \`npm run dev\` if it is running.`);
}
