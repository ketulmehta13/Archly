/**
 * The account store the app uses, for the command-line account scripts
 * (check-login, reset-password): the same MongoDB database (see
 * src/server/db/mongo-target.ts) or the same development JSON file.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { describeMongo, mongoDbName } from "../../src/server/db/mongo-target.ts";

export interface StoredUser {
  id: string;
  email: string;
  name?: string;
  passwordHash?: string;
  createdAt?: number;
  /** Every other field on the record (verification, plan, status…), as stored. */
  extra: Record<string, unknown>;
}

export interface AccountStore {
  /** Where the data lives, e.g. 'MongoDB database "draftdb" on cluster0…'. */
  describe: string;
  findUser(email: string): Promise<StoredUser | null>;
  /** Emails that match ignoring case and spaces (to spot a stored variant). */
  similarEmails(email: string): Promise<string[]>;
  /** The user's workspaces (owned or member of), by name. */
  workspacesOf(userId: string): Promise<string[]>;
  setPasswordHash(userId: string, hash: string): Promise<void>;
  /** Sets fields on the user record (e.g. role, emailVerified). */
  setFields(userId: string, fields: Record<string, unknown>): Promise<void>;
  close(): Promise<void>;
}

export function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    try {
      process.loadEnvFile(file);
    } catch {
      // optional file
    }
  }
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const KNOWN = new Set(["_id", "id", "email", "name", "passwordHash", "createdAt"]);
const toUser = (doc: Record<string, unknown>): StoredUser => ({
  id: String(doc._id ?? doc.id),
  email: String(doc.email),
  name: typeof doc.name === "string" ? doc.name : undefined,
  passwordHash: typeof doc.passwordHash === "string" ? doc.passwordHash : undefined,
  createdAt: typeof doc.createdAt === "number" ? doc.createdAt : undefined,
  extra: Object.fromEntries(Object.entries(doc).filter(([k]) => !KNOWN.has(k))),
});

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function openAccountStore(env = process.env): Promise<AccountStore> {
  if ((env.ARCHLY_STORE ?? env.DRAFTDB_STORE) === "memory")
    throw new Error("ARCHLY_STORE=memory keeps accounts in memory only: there is nothing on disk to check or reset.");

  const uri = env.MONGODB_URI;
  if (uri) {
    const { default: mongoose } = await import("mongoose");
    await mongoose.connect(uri, { dbName: mongoDbName(uri, env), serverSelectionTimeoutMS: 8000 });
    const users = mongoose.connection.collection<Record<string, unknown>>("users");
    return {
      describe: describeMongo(uri, env),
      async findUser(email) {
        const doc = await users.findOne({ email: normalizeEmail(email) });
        return doc ? toUser(doc) : null;
      },
      async similarEmails(email) {
        const docs = await users
          .find({ email: { $regex: `^\\s*${escapeRegex(normalizeEmail(email))}\\s*$`, $options: "i" } })
          .project({ email: 1 })
          .limit(5)
          .toArray();
        return docs.map((d) => String(d.email));
      },
      async workspacesOf(userId) {
        const owned = await mongoose.connection.collection("workspaces").find({ ownerId: userId }).toArray();
        const memberOf = await mongoose.connection.collection("members").find({ userId }).toArray();
        return [
          ...owned.map((w) => `${String(w.name)} (owner${w.personal ? ", personal" : ""})`),
          ...memberOf.filter((m) => m.role !== "owner").map((m) => `workspace ${String(m.workspaceId)} (${String(m.role)})`),
        ];
      },
      async setPasswordHash(userId, hash) {
        await this.setFields(userId, { passwordHash: hash });
      },
      async setFields(userId, fields) {
        const r = await users.updateOne({ _id: userId as never }, { $set: fields });
        if (r.matchedCount !== 1) throw new Error("The account disappeared while updating it.");
      },
      close: () => mongoose.disconnect(),
    };
  }

  const file = join(process.cwd(), ".data", "draftdb.json");
  type FileData = Record<string, Record<string, unknown>[] | undefined>;
  const read = async (): Promise<FileData> => {
    try {
      return JSON.parse(await readFile(file, "utf8")) as FileData;
    } catch {
      return {};
    }
  };
  return {
    describe: `JSON file ${join(".data", "draftdb.json")} (MONGODB_URI is not set in the environment, .env.local or .env)`,
    async findUser(email) {
      const doc = (await read()).users?.find((u) => u.email === normalizeEmail(email));
      return doc ? toUser(doc) : null;
    },
    async similarEmails(email) {
      const want = normalizeEmail(email);
      return ((await read()).users ?? []).map((u) => String(u.email)).filter((e) => normalizeEmail(e) === want);
    },
    async workspacesOf(userId) {
      const data = await read();
      return (data.workspaces ?? [])
        .filter((w) => w.ownerId === userId)
        .map((w) => `${String(w.name)} (owner${w.personal ? ", personal" : ""})`);
    },
    async setPasswordHash(userId, hash) {
      await this.setFields(userId, { passwordHash: hash });
    },
    async setFields(userId, fields) {
      const data = await read();
      const user = data.users?.find((u) => u.id === userId || u._id === userId);
      if (!user) throw new Error("The account disappeared while updating it.");
      Object.assign(user, fields);
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify(data), "utf8");
      await rename(tmp, file);
    },
    close: async () => undefined,
  };
}

/** Reads a line from the terminal without echoing it (for passwords). */
export function readHidden(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return Promise.reject(new Error("Run this in a terminal: the password is typed, never passed as an argument."));
  process.stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const done = (err?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      process.stdout.write("\n");
      if (err) reject(err);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return done();
        if (ch === "\u0003") return done(new Error("Cancelled."));
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** "scrypt N=16384 r=8 p=1, salt AbCd…" without the hash itself. */
export function hashSummary(hash: string | undefined): string {
  if (!hash) return "(missing)";
  const [alg, n, r, p, salt] = hash.split("$");
  return alg === "scrypt" && salt ? `scrypt N=${n} r=${r} p=${p}, salt ${salt.slice(0, 4)}…` : `unrecognised format (${hash.slice(0, 7)}…)`;
}
