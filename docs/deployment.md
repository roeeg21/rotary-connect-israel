# Deployment

The site runs on Vercel from the `main` branch. Docker is for running it on your own computer or server. Settings are listed in `.env.example`.

## Before the next release: passwords that must be replaced

**Only the owner of the MongoDB account can do this. Until it is done, treat the database as open to anyone.**

This repository is public and contains database addresses with their password in two places:

- `mobile/.env`, tracked today
- `scripts/upload-mock-data.ts`, deleted, but still readable in git history (commit `683503e0`)

Names starting with `EXPO_PUBLIC_` are also meant to be copied into the mobile app that people install.

1. In MongoDB Atlas, open **Database Access** and create a new user with **readWrite** on the app's database only.
2. Put its address in `MONGODB_URI` on Vercel and redeploy. Check that sign-in works.
3. Delete the old database user. If the two files name different users, delete both. Changing the code does not help while the old password still works.
4. Under **Network Access**, remove addresses you do not recognise. Under **Activity Feed** and the access history, look for sign-ins you do not recognise.
5. Set `APP_SECRET` on Vercel (`openssl rand -hex 32`). Without it, codes are protected by a key made from `MONGODB_URI`.
6. Remove the two `MONGODB` lines from `mobile/.env`. The mobile app needs only `EXPO_PUBLIC_API_URL`.

Do not rewrite git history to hide the old password: this breaks the Lovable project, and copies already exist.

## Vercel

1. Set at least `MONGODB_URI`, `MONGODB_DB_NAME`, `APP_SECRET` and an email service. Never set `APP_ENV=local`.
   - Brevo: set `BREVO_API_KEY` and `BREVO_SENDER_EMAIL`. The sender must be confirmed in Brevo, but needs no domain of its own: Brevo replaces a free address such as Gmail with one of its own. Brevo is used whenever both are set.
   - Resend: set `RESEND_API_KEY` and `RESEND_FROM_EMAIL`.
   - The sender in `RESEND_FROM_EMAIL` must use a domain verified at resend.com/domains. An address ending in `resend.dev` only delivers to the owner of the Resend account, so nobody else could register or sign in.
2. Back up the database, then run the migration (both below).
3. Merge to `main`. Vercel builds and publishes it.
4. Check the homepage, sign in with an emailed code, and open `/me`.

Passwords saved by earlier versions no longer work, because anyone could set one for any address. Those people sign in with an emailed code and can then choose a new password.

## Docker

Needs Docker with Compose 2.24 or later.

```bash
node scripts/db-local-secrets.mjs
docker compose --env-file .env.docker.local up --build --wait
```

Open http://127.0.0.1:5314. One-time codes appear in `docker compose --env-file .env.docker.local logs app`.

- The first command writes random passwords to `.env.docker.local`, which git ignores. The database keeps the passwords it first started with, so do not delete this file while keeping the data.
- The database has no open port and no internet access. Only the app can reach it.
- `docker compose --env-file .env.docker.local down` stops everything. Adding `-v` also **deletes the data**.

**Your own database:** in `.env.docker.local`, delete `COMPOSE_PROFILES` and change `MONGODB_URI`. The local database then does not start.

**On a real server:** remove `APP_ENV`, add the Resend settings, and put a reverse proxy with HTTPS in front. The proxy must replace (not extend) `X-Forwarded-For`, set `X-Forwarded-Proto`, and `TRUST_PROXY` must be `1`. The health check covers the web server, not the database.

## Database migration

The app creates its own indexes. The migration also adds validators, the index that deletes expired drafts, and a report of problem data. It is safe to repeat.

```bash
# Shows what would change
node --env-file=.env.local --experimental-strip-types scripts/db-migrate.ts
# Changes it
node --env-file=.env.local --experimental-strip-types scripts/db-migrate.ts --apply
```

- A database elsewhere, such as Atlas, also needs `--allow-remote`. Check the printed host and database name first.
- Validators need the `dbAdmin` role. Use a separate user for this, not the app's.
- Exit code 2 means some items need your attention; they are listed as `PROBLEM`.
- `--remove-ownerless-drafts` with `--apply` permanently deletes unfinished registrations from before drafts had an owner. They hold personal details and nobody can open them any more. Look at the count in the dry run first.
- With the Docker database: `docker compose --env-file .env.docker.local run --rm db-migrate`, then again with `--apply`.

## Backup and restore

**Atlas:** paid clusters have **Backup** in the cluster menu. Take a snapshot before every migration and check that it finished. Free clusters have no backups; use `mongodump`.

**mongodump** (MongoDB Database Tools). Keep the address out of the command, where other programs can see it. Put `uri: "..."` in a file only you can read:

```bash
chmod 600 ~/rotary-backup.yaml
mongodump --config ~/rotary-backup.yaml --db rotary_connect_israel --gzip --archive=rotary-$(date +%F).gz
```

**Docker database:**

```bash
docker compose --env-file .env.docker.local exec -T mongo sh -c \
  'mongodump -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db "$MONGO_INITDB_DATABASE" --gzip --archive' > backup.gz
```

**Restore** into a new name first, check it, then point `MONGODB_DB_NAME` at it:

```bash
mongorestore --config ~/rotary-backup.yaml --gzip --archive=rotary-2026-01-31.gz \
  --nsFrom 'rotary_connect_israel.*' --nsTo 'rotary_restored.*'
```

Backups contain everything in the database, including password hashes. Encrypt them, limit who can read them, and delete them on a schedule. An account someone deleted is still in older backups; delete it again after a restore.

## Rolling back

**The site:** in Vercel, open **Deployments**, choose the last good one and select **Instant Rollback**. With Docker, check out the earlier commit and run `up --build` again.

**The database:** indexes and validators do not need a rollback; older code ignores them. To remove a validator:

```js
db.runCommand({ collMod: "users", validator: {}, validationLevel: "off" });
```

Two things cannot be undone by going back to older code:

- Passwords set or used since the release are stored in a newer format that older code cannot read. Those people need to sign in with an emailed code.
- Deleted drafts come back only from a backup.
