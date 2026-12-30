---
name: registration-security-check
description: Verify registration, sign-in and search against a real local MongoDB, or add a registration field end to end. Use after changing anything in accounts, sessions, codes, drafts, chat, photos or search, and whenever a profile field is added or renamed.
---

# Registration security check

Read `docs/registration-architecture.md` first. It holds the contracts.

- **Input:** the change to check, or the new field: name, type, who may see it, whether it is searchable.
- **Output:** pass or fail for each check with the evidence, and what was not checked.

## Safety

- Use only a throwaway database on this computer. Never read `.env.local` or `mobile/.env`, and never connect to a remote host.
- Use invented people. Never paste codes, tokens or connection addresses into a report.

## Verify the stack

1. Start a throwaway replica set (transactions need one):
   ```bash
   DB=$(mktemp -d)
   mongod --dbpath "$DB" --port 27313 --bind_ip 127.0.0.1 --replSet rs0 --fork --logpath "$DB/log"
   mongosh --quiet --port 27313 --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27313"}]})'
   export TEST_MONGODB_URI="mongodb://127.0.0.1:27313/?directConnection=true"
   ```
2. Run `npx vitest run`. Confirm the database tests **ran**; without `TEST_MONGODB_URI` they are skipped and prove nothing.
3. Run the migration twice; the second run must change nothing:
   ```bash
   MONGODB_URI="$TEST_MONGODB_URI" MONGODB_DB_NAME=check node --experimental-strip-types scripts/db-migrate.ts --apply
   ```
4. Check these in tests, or by hand in the Docker setup (`docs/deployment.md`):
   - Without a verified email, no account is created.
   - A code fails on second use, after 5 wrong attempts, and in another browser.
   - Another browser's cookie cannot read, change or finish a draft or chat.
   - Finishing twice returns one account.
   - A guest never sees a real account. A member sees only what its owner allows.
   - Changing a password ends other sessions. Deleting an account also removes its photos and search entry.
   - The logs contain no names, emails or messages.
5. Stop only the server you started: `mongosh --quiet --port 27313 admin --eval 'db.shutdownServer()'`.

## Add a registration field

Work in this order. A missed step usually loses data silently.

1. **Schema:** `src/lib/registration-schema.ts`, with a type and a limit. This is also the whitelist: `sanitizeDraftData` drops anything not in it. Never add it to `SERVER_FIELDS` in `registration-input.ts` unless only the server sets it.
2. **Rules:** if it is required, add it to `validateRegistration` in `registration-input.ts`.
3. **Chat:** the field and its question in `conversation.ts` and `registration-interview.ts`, then `chatToRegistrationData` in `registration-mapping.ts`.
4. **Form:** the input in `src/routes/register-form.tsx`, with Hebrew and English text in `i18n.tsx`.
5. **Search:** add it to the search projection only if other members may see it. Never add date of birth, age, military details, consent or an exact address. Contact and family details follow their own privacy choice.
6. **Database:** add it to `VALIDATORS` in `scripts/db-migrate.ts` only if every account will always have the right type. A broken rule writes the whole document to the database log.
7. **Tests:** form and chat give the same saved value; a wrong type and too long text are dropped; removing it while editing removes it from the account; guests cannot see it.

## When something fails

- `Transaction numbers are only allowed` means the database is not a replica set. The app then runs the steps without a transaction, so a pass does not cover rollback.
- `rate_limited` in tests means old counters. Use a new database name; do not raise the limits.
- Never weaken a check to make a test pass. Report the failure with the file and line.
