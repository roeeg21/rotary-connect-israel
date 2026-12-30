/**
 * Brings a database up to date: indexes, schema validators and a report of problem data.
 *
 *   node --experimental-strip-types scripts/db-migrate.ts            shows what would change
 *   node --experimental-strip-types scripts/db-migrate.ts --apply    changes it
 *
 * Other options:
 *   --allow-remote             needed for any database that is not on this computer
 *   --remove-ownerless-drafts  with --apply, deletes old unfinished registrations nobody can open
 *
 * Reads MONGODB_URI and MONGODB_DB_NAME. Prints counts and names only, never people's data or
 * credentials. Safe to run again at any time.
 */
import { register } from "node:module";
import { MongoClient, MongoServerError, type Db, type Document } from "mongodb";

// The app imports its files without ".ts", which only a bundler understands. This lets Node read
// the collection names and indexes from the app itself, so there is no second list to maintain.
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      try { return await next(specifier, context); }
      catch (error) {
        if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith("."))
          return next(specifier + ".ts", context);
        throw error;
      }
    }`)}`,
);
const { COLLECTIONS, INDEXES } =
  (await import("../src/lib/mongo.server.ts")) as typeof import("../src/lib/mongo.server.ts");
type Name = keyof typeof COLLECTIONS;
type Index = { key: Record<string, 1 | -1>; name: string; [option: string]: unknown };

const OPTIONS = ["--apply", "--allow-remote", "--remove-ownerless-drafts"];
const args = process.argv.slice(2);
const unknown = args.filter((arg) => !OPTIONS.includes(arg));
if (unknown.length) stop(`Unknown option. Use: ${OPTIONS.join(" ")}`);
const apply = args.includes("--apply");

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

// --- Rules the database checks ------------------------------------------------------------------

const text = { bsonType: "string" };
const date = { bsonType: "date" };
const flag = { bsonType: "bool" };
const number = { bsonType: "number" };
const id = { bsonType: "objectId" };
const object = { bsonType: "object" };
const array = { bsonType: "array" };
const hash = { bsonType: "string", pattern: "^[0-9a-f]{64}$" };
const rule = (required: string[], properties: Document): Document => ({
  // MongoDB rejects an empty "required" list.
  $jsonSchema: { bsonType: "object", ...(required.length && { required }), properties },
});

/**
 * A write that breaks a rule is saved, but MongoDB copies the whole document into its own log. The
 * rules therefore cover only what every correct version of the app writes; see docs/security.md.
 * Unknown fields stay allowed, so a new field needs no migration.
 */
const VALIDATORS: Partial<Record<Name, Document>> = {
  users: rule(["email", "emailLower", "createdAt", "updatedAt"], {
    email: text,
    emailLower: { bsonType: "string", pattern: "^[^A-Z\\s]+@[^A-Z\\s]+$" },
    passwordHash: text,
    firstName: text,
    lastName: text,
    onboarded: flag,
    emailVerified: flag,
    privacy: {
      bsonType: "object",
      properties: { allowSearch: flag, showEmail: flag, showPhone: flag, showFamilyInfo: flag },
    },
    consent: object,
    children: array,
    createdAt: date,
    updatedAt: date,
  }),
  sessions: rule(["userId", "method", "createdAt", "renewedAt", "expiresAt"], {
    _id: hash,
    userId: id,
    method: { enum: ["code", "password", "registration"] },
    createdAt: date,
    renewedAt: date,
    expiresAt: date,
  }),
  codes: rule(["purpose", "emailLower", "codeHash", "attempts", "expiresAt"], {
    _id: hash,
    purpose: { enum: ["sign-in", "registration"] },
    emailLower: text,
    codeHash: hash,
    ownerHash: hash,
    attempts: number,
    expiresAt: date,
  }),
  verifiedEmails: rule(["emailLower", "expiresAt"], {
    _id: hash,
    emailLower: text,
    expiresAt: date,
  }),
  rateLimits: rule(["count", "expiresAt"], { _id: text, count: number, expiresAt: date }),
  drafts: rule(["id", "ownerHash", "data", "version", "createdAt", "updatedAt", "expiresAt"], {
    id: text,
    ownerHash: hash,
    data: object,
    version: number,
    createdAt: date,
    updatedAt: date,
    expiresAt: date,
  }),
  chats: rule(
    ["ownerHash", "sessionId", "state", "messages", "createdAt", "updatedAt", "expiresAt"],
    {
      ownerHash: hash,
      sessionId: text,
      state: object,
      messages: array,
      createdAt: date,
      updatedAt: date,
      expiresAt: date,
    },
  ),
  completions: rule(["userId", "expiresAt"], { _id: text, userId: id, expiresAt: date }),
  // Owned by an account, or by an unfinished registration. Other fields belong to photos.server.ts.
  photos: {
    $and: [
      rule([], { ownerHash: hash, userId: id, expiresAt: date }),
      { $or: [{ ownerHash: { $exists: true } }, { userId: { $exists: true } }] },
    ],
  },
  aiUsage: rule(["day", "scope", "calls", "expiresAt"], {
    day: text,
    scope: text,
    calls: number,
    failures: number,
    inputTokens: number,
    outputTokens: number,
    expiresAt: date,
  }),
};

// --- Work ---------------------------------------------------------------------------------------

const say = (mark: string, message: string) => console.log(`  ${mark.padEnd(8)} ${message}`);
const done = apply ? "changed" : "would";
const problems: string[] = [];
const problem = (message: string) => {
  problems.push(message);
  say("PROBLEM", message);
};
const reason = (error: unknown) =>
  error instanceof MongoServerError
    ? `${error.codeName ?? "server error"} (${error.code})`
    : ((error as Error)?.name ?? "unknown error");

/** Same content regardless of the order of its keys. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );

function wantedIndexes(name: Name): Index[] {
  const indexes = [...((INDEXES[name] ?? []) as Index[])];
  // Drafts carry expiresAt but the app's list has no index to act on it. The name is the one the
  // previous version of the app created, so this changes nothing where it already exists.
  if (name === "drafts" && !indexes.some((index) => canonical(index.key) === '{"expiresAt":1}')) {
    indexes.push({ key: { expiresAt: 1 }, name: "expiresAt_1", expireAfterSeconds: 0 });
  }
  return indexes;
}

async function migrateCollection(db: Db, name: Name): Promise<void> {
  const collectionName = COLLECTIONS[name]();
  console.log(`\n${collectionName}`);
  const [info] = await db.listCollections({ name: collectionName }).toArray();
  if (!info) {
    say(done, "create the collection");
    if (apply) await db.createCollection(collectionName);
  }
  const collection = db.collection(collectionName);

  const existing = info ? await collection.listIndexes().toArray() : [];
  // Key order matters in an index, so keys are compared as written.
  const same = (a: Document, b: Document) =>
    JSON.stringify(a["key"]) === JSON.stringify(b["key"]) &&
    !!a["unique"] === !!b["unique"] &&
    a["expireAfterSeconds"] === b["expireAfterSeconds"];
  const wanted = wantedIndexes(name);
  for (const index of wanted) {
    const match = existing.find((item) => item["name"] === index.name);
    const twin = existing.find((item) => JSON.stringify(item["key"]) === JSON.stringify(index.key));
    if (match && same(match, index)) {
      say("ok", `index ${index.name}`);
    } else if (match || twin) {
      problem(
        `index ${index.name} conflicts with existing ${(match ?? twin)?.["name"]}; compare and drop one by hand`,
      );
    } else {
      const { key, ...options } = index;
      const failure = apply
        ? await collection.createIndex(key, options).then(() => undefined, reason)
        : undefined;
      if (failure) problem(`index ${index.name} was not created: ${failure}`);
      else say(done, `create index ${index.name}`);
    }
  }
  const extra = existing.filter(
    (item) => item["name"] !== "_id_" && !wanted.some((index) => index.name === item["name"]),
  );
  if (extra.length)
    say("note", `other indexes, left alone: ${extra.map((i) => i["name"]).join(", ")}`);

  const validator = VALIDATORS[name];
  if (!validator) return;
  if (info) {
    const failing = await collection.countDocuments({ $nor: [validator] });
    if (failing) problem(`${failing} existing document(s) do not match the validator`);
  }
  const options = (info as { options?: Document } | undefined)?.options ?? {};
  if (
    canonical(options["validator"]) === canonical(validator) &&
    options["validationLevel"] === "moderate" &&
    options["validationAction"] === "warn"
  ) {
    say("ok", "validator");
    return;
  }
  const failure = apply
    ? await db
        .command({
          collMod: collectionName,
          validator,
          validationLevel: "moderate",
          validationAction: "warn",
        })
        .then(() => undefined, reason)
    : undefined;
  if (failure) problem(`validator was not set: ${failure}`);
  else {
    say(done, `${options["validator"] ? "replace" : "add"} the validator (warns, never blocks)`);
  }
}

async function reportData(db: Db): Promise<void> {
  console.log("\nData checks");
  const users = db.collection(COLLECTIONS.users());
  const [duplicates] = await users
    .aggregate([
      { $match: { email: { $type: "string" } } },
      { $group: { _id: { $toLower: { $trim: { input: "$email" } } }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $group: { _id: null, emails: { $sum: 1 }, accounts: { $sum: "$count" } } },
    ])
    .toArray();
  if (duplicates) {
    problem(
      `${duplicates["emails"]} email(s) are used by ${duplicates["accounts"]} accounts; merge them by hand`,
    );
  } else {
    say("ok", "no duplicate emails");
  }

  const remove = args.includes("--remove-ownerless-drafts");
  const ownerless = { ownerHash: { $exists: false } };
  const legacyChats = process.env["MONGODB_CHAT_COLLECTION"] || "chat_sessions";
  for (const name of [COLLECTIONS.drafts(), legacyChats]) {
    const collection = db.collection(name);
    const count = await collection.countDocuments(ownerless);
    if (!count) {
      say("ok", `${name}: none without an owner`);
    } else if (remove) {
      say(done, `delete ${count} without an owner from ${name}`);
      if (apply) await collection.deleteMany(ownerless);
    } else {
      problem(
        `${name}: ${count} without an owner. They hold personal details and nobody can open them. Remove with --remove-ownerless-drafts`,
      );
    }
  }
}

// --- Start --------------------------------------------------------------------------------------

const uri = process.env["MONGODB_URI"];
if (!uri) stop("MONGODB_URI is not set.");
const databaseName = process.env["MONGODB_DB_NAME"] || "rotary_connect_israel";

let client: MongoClient;
try {
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 8_000 });
} catch {
  // The driver's own message can quote the address, password included.
  stop("MONGODB_URI is not a valid MongoDB address.");
}
const hosts = client.options.srvHost
  ? [client.options.srvHost]
  : client.options.hosts.map((address) => address.host ?? address.socketPath ?? "unknown");
// compose.yaml names its own private database here.
const localHosts = ["localhost", "127.0.0.1", "::1", process.env["DB_MIGRATE_LOCAL_HOST"]];
const isLocal = !client.options.srvHost && hosts.every((host) => localHosts.includes(host));

console.log(`Host:     ${hosts.join(", ")}`);
console.log(`Database: ${databaseName}`);
console.log(`Mode:     ${apply ? "APPLY" : "dry run, nothing is written"}`);
if (!isLocal && !args.includes("--allow-remote")) {
  stop("\nThis database is not on this computer. Take a backup, then add --allow-remote.");
}

try {
  await client.connect();
  const db = client.db(databaseName);
  for (const name of Object.keys(COLLECTIONS) as Name[]) await migrateCollection(db, name);
  await reportData(db);
  console.log(
    `\n${problems.length} problem(s).${apply ? "" : " Nothing was written; add --apply to make the changes."}`,
  );
  if (apply && problems.length) process.exitCode = 2;
} catch (error) {
  console.error(`\nStopped: ${reason(error)}`);
  process.exitCode = 1;
} finally {
  await client.close();
}
