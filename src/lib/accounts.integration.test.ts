/**
 * Attacks and failures against the real registration and sign-in code with a real local MongoDB.
 * Runs only when TEST_MONGODB_URI is set, and only against this computer:
 *   TEST_MONGODB_URI="mongodb://127.0.0.1:27017/?directConnection=true" npm test
 */
import { createHash, pbkdf2Sync, randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const uri = process.env["TEST_MONGODB_URI"];
if (uri && !/^mongodb:\/\/(?:[^@/]*@)?(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/.test(uri)) {
  throw new Error("TEST_MONGODB_URI must point to this computer");
}

// Each "browser" is a cookie jar; the server functions under test read and write only cookies.
let jar = new Map<string, string>();
let address = "203.0.113.7";
let request = new Request("http://localhost/");
function newBrowser() {
  request = new Request("http://localhost/");
  return new Map<string, string>();
}
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => request,
  getCookie: (name: string) => jar.get(name),
  setCookie: (name: string, value: string) => void jar.set(name, value),
  deleteCookie: (name: string) => void jar.delete(name),
  getRequestIP: () => address,
  getRequestHeader: () => undefined,
  getRequestProtocol: () => "http",
}));

const consent = { dataAccuracy: true, privacyNotice: true, familyDataProcessing: false };
const privacy = { allowSearch: true, showEmail: false, showPhone: false, showFamilyInfo: false };
const person = {
  firstName: "Noa",
  lastName: "Example",
  email: "noa@example.com",
  clubId: "test-club",
  joinYear: "2015",
};
const PASSWORD = "Rimon-Kaful-71";

describe.skipIf(!uri)("accounts with a real database", () => {
  let accounts: typeof import("./accounts.server");
  let drafts: typeof import("./registration-service.server");
  let owners: typeof import("./registration-owner.server");
  let sessions: typeof import("./session.server");
  let mongo: typeof import("./mongo.server");
  let otp: typeof import("./otp.server");
  const lastCode = { value: "" };

  beforeAll(async () => {
    vi.stubEnv("MONGODB_URI", uri!);
    vi.stubEnv("MONGODB_DB_NAME", "rc_accounts_test");
    vi.stubEnv("MONGODB_USERS_COLLECTION", "users");
    vi.stubEnv("APP_ENV", "local");
    vi.stubEnv("APP_SECRET", "test-secret-test-secret-test-secret");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("BREVO_API_KEY", "");
    vi.stubEnv("VERCEL", "");
    vi.spyOn(console, "info").mockImplementation((text: string) => {
      lastCode.value = /(\d{6})/.exec(text)?.[1] ?? "";
    });
    accounts = await import("./accounts.server");
    drafts = await import("./registration-service.server");
    owners = await import("./registration-owner.server");
    sessions = await import("./session.server");
    mongo = await import("./mongo.server");
    otp = await import("./otp.server");
  });
  beforeEach(async () => {
    jar = newBrowser();
    const db = await mongo.getDb();
    for (const { name } of await db.listCollections().toArray()) {
      await db.collection(name).deleteMany({});
    }
  });
  afterAll(async () => {
    await (await mongo.getDb()).dropDatabase();
    await (await mongo.getMongoClient()).close();
    vi.unstubAllEnvs();
  });

  const users = () => mongo.getCollection<import("./accounts.server").UserDocument>("users");
  async function prepare(data: object = person, verified = true) {
    const owner = owners.requireRegistrationOwner();
    const draft = await drafts.createDraft(owner, "form", data);
    if (verified) await accounts.recordVerifiedEmail(owner, person.email);
    return { owner, source: { type: "form" as const, draftId: draft.id } };
  }
  async function register(data: object = person) {
    const { owner, source } = await prepare(data);
    return accounts.finishRegistration(owner, { source, privacy, consent, password: PASSWORD });
  }
  const code = (error: unknown) => (error as { code?: string }).code;
  const failure = (work: Promise<unknown>) => work.then(() => "succeeded", code);

  it("creates one complete account, signs in and removes the draft", async () => {
    await register();
    const user = await (await users()).findOne({ emailLower: person.email });
    expect(user).toMatchObject({ onboarded: true, club: "test-club", emailVerified: true });
    expect(user?.passwordHash).toMatch(/^scrypt/);
    expect(await sessions.getSession()).toMatchObject({ userId: user?._id });
    expect(await (await mongo.getCollection("drafts")).countDocuments()).toBe(0);
  });

  it("refuses an email that was not proven, whatever the draft claims", async () => {
    const { owner, source } = await prepare({ ...person, emailVerified: true }, false);
    const result = failure(
      accounts.finishRegistration(owner, { source, privacy, consent, password: PASSWORD }),
    );
    expect(await result).toBe("email_unverified");
    expect(await (await users()).countDocuments()).toBe(0);
  });

  it("cannot take over an existing account or change its password", async () => {
    await register();
    const before = await (await users()).findOne({});
    jar = newBrowser();
    expect(await failure(register({ ...person, firstName: "Attacker" }))).toBe("account_exists");
    expect(await (await users()).findOne({})).toEqual(before);
  });

  it("does not let a signed-in browser replace the password without the current one", async () => {
    await register();
    expect(await failure(register())).toBe("password_exists");
    const session = await sessions.requireSession();
    expect(await failure(accounts.changePassword(session, "Another-Pass-99", "wrong"))).toBe(
      "wrong_password",
    );
    await accounts.changePassword(session, "Another-Pass-99", PASSWORD);
    expect(await failure(accounts.signInWithPassword(person.email, PASSWORD))).toBe(
      "wrong_credentials",
    );
  });

  it("changing the password signs out other devices", async () => {
    await register();
    const other = jar;
    jar = newBrowser();
    await accounts.signInWithPassword(person.email, PASSWORD);
    await accounts.changePassword(await sessions.requireSession(), "Another-Pass-99", PASSWORD);
    expect(await sessions.getSession()).not.toBeNull();
    jar = other;
    expect(await sessions.getSession()).toBeNull();
  });

  it("keeps drafts private to the browser that wrote them", async () => {
    const { source } = await prepare();
    jar = newBrowser();
    const stranger = owners.requireRegistrationOwner();
    expect(await drafts.getDraft(stranger, source.draftId)).toBeNull();
    expect(await drafts.getLatestDraft(stranger)).toBeNull();
    expect(await failure(drafts.updateDraft(stranger, source.draftId, 1, { data: {} }))).toBe(
      "not_found",
    );
    expect(await drafts.deleteDraft(stranger, source.draftId)).toBe(false);
  });

  it("repeating or doubling the final request creates one account", async () => {
    const { owner, source } = await prepare();
    const request = { source, privacy, consent, password: PASSWORD };
    const results = await Promise.allSettled([
      accounts.finishRegistration(owner, request),
      accounts.finishRegistration(owner, request),
    ]);
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
    expect((await accounts.finishRegistration(owner, request)).email).toBe(person.email);
    expect(await (await users()).countDocuments()).toBe(1);
  });

  it("reports a change made in another tab instead of overwriting it", async () => {
    const { owner, source } = await prepare();
    await drafts.updateDraft(owner, source.draftId, 1, { data: { ...person, city: "Haifa" } });
    const stale = drafts.updateDraft(owner, source.draftId, 1, { data: person });
    expect(await failure(stale)).toBe("conflict");
    expect((await drafts.getDraft(owner, source.draftId))?.data.city).toBe("Haifa");
  });

  it("stores no family member under 28 and nothing hidden behind 'no'", async () => {
    const year = new Date().getFullYear();
    await register({
      ...person,
      hasSpouse: false,
      spouse: { firstName: "Hidden" },
      hasChildren: true,
      hasEligibleChildren: true,
      children: [{ firstName: "Minor", birthYear: String(year - 10) }],
    });
    expect(JSON.stringify(await (await users()).findOne({}))).not.toMatch(/Hidden|Minor/);
  });

  it("drops role, owner and other fields a page tries to add", async () => {
    await register({ ...person, role: "admin", _id: "x", passwordHash: "x", onboarded: false });
    const user = await (await users()).findOne({});
    expect(user).not.toHaveProperty("role");
    expect(user?.passwordHash).toMatch(/^scrypt/);
  });

  it("never accepts passwords stored by the first version, which anyone could plant", async () => {
    await register();
    const salt = randomBytes(16);
    const planted = [
      createHash("sha256").update(PASSWORD).digest("hex"),
      Buffer.concat([salt, pbkdf2Sync(PASSWORD, salt, 100_000, 32, "sha256")]).toString("base64"),
    ];
    for (const passwordHash of planted) {
      await (await users()).updateOne({}, { $set: { passwordHash } });
      expect(await failure(accounts.signInWithPassword(person.email, PASSWORD))).toBe(
        "wrong_credentials",
      );
    }
    // The real owner gets in with an emailed code and can choose a new password.
    expect(await accounts.signInWithVerifiedEmail(person.email)).toMatchObject({
      hasPassword: false,
    });
    await accounts.changePassword(await sessions.requireSession(), "Another-Pass-99");
    expect(await accounts.signInWithPassword(person.email, "Another-Pass-99")).toBeTruthy();
  });

  it("a stranger's attempts do not stop the owner from receiving a code", async () => {
    for (let i = 0; i < 6; i++) await failure(otp.sendCode(person.email, "sign-in"));
    address = "198.51.100.9";
    expect(await failure(otp.sendCode(person.email, "sign-in"))).toBe("succeeded");
    address = "203.0.113.7";
  });

  it("the old registration cookie opens nothing after a password change", async () => {
    const { owner, source } = await prepare();
    const request = { source, privacy, consent, password: PASSWORD };
    await accounts.finishRegistration(owner, request);
    await accounts.changePassword(await sessions.requireSession(), "Another-Pass-99", PASSWORD);
    jar = newBrowser();
    expect(await failure(accounts.finishRegistration(owner, request))).toBe("not_found");
    expect(await sessions.getSession()).toBeNull();
  });

  it("one-time codes work once, only for their purpose, and lock after five misses", async () => {
    const owner = owners.requireRegistrationOwner();
    const first = await otp.sendCode(person.email, "registration", owner);
    expect(await failure(otp.verifyCode(first.sessionKey, lastCode.value, "sign-in"))).not.toBe(
      "succeeded",
    );
    const good = await otp.sendCode(person.email, "registration", owner);
    const value = lastCode.value;
    expect(await otp.verifyCode(good.sessionKey, value, "registration", owner)).toBe(person.email);
    expect(await failure(otp.verifyCode(good.sessionKey, value, "registration", owner))).toBe(
      "code_expired",
    );
    const locked = await otp.sendCode(person.email, "registration", owner);
    const right = lastCode.value;
    const wrong = right === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) {
      await failure(otp.verifyCode(locked.sessionKey, wrong, "registration", owner));
    }
    expect(await failure(otp.verifyCode(locked.sessionKey, right, "registration", owner))).toBe(
      "code_expired",
    );
    const stored = JSON.stringify(await (await mongo.getCollection("codes")).find().toArray());
    expect(stored).not.toContain(right);
  });

  it("limits how many codes one address can receive", async () => {
    const results: unknown[] = [];
    for (let i = 0; i < 7; i++) results.push(await failure(otp.sendCode(person.email, "sign-in")));
    expect(results.at(-1)).toBe("rate_limited");
  });

  it("only edits the account the edit was started from", async () => {
    await register();
    const owner = owners.requireRegistrationOwner();
    const edit = await accounts.startProfileEdit(owner, await sessions.requireSession());
    await drafts.updateDraft(owner, edit.id, edit.version, {
      data: { ...person, lastName: "Changed", email: "someone@example.com" },
    });
    const source = { type: "form" as const, draftId: edit.id };
    expect(await failure(accounts.finishRegistration(owner, { source, privacy, consent }))).toBe(
      "signed_out",
    );
    expect((await (await users()).findOne({}))?.lastName).toBe("Example");
  });

  it("deleting needs proof of identity and removes the person", async () => {
    await register();
    const session = await sessions.requireSession();
    expect(await failure(accounts.deleteAccount(session))).toBe("wrong_password");
    await accounts.startProfileEdit(owners.requireRegistrationOwner(), session);
    await accounts.deleteAccount(session, PASSWORD);
    expect(await (await mongo.getCollection("drafts")).countDocuments()).toBe(0);
    expect(await (await users()).countDocuments()).toBe(0);
    expect(await sessions.getSession()).toBeNull();
  });

  it("gives a first visit one owner, however often it is asked for", () => {
    const sent = jar;
    jar = newBrowser();
    const first = owners.requireRegistrationOwner();
    jar.clear(); // the browser has not sent the new cookie back yet
    expect(owners.requireRegistrationOwner()).toBe(first);
    jar = sent;
  });

  it("ignores a forged session cookie", async () => {
    await register();
    for (const name of jar.keys()) jar.set(name, new ObjectId().toHexString().repeat(2));
    expect(await sessions.getSession()).toBeNull();
  });
});
