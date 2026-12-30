# Security

What is protected, how, and what is not.

## What could go wrong

| Risk                                           | Protection                                                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Someone reads the database                     | Not published by Docker. The app's database user has access to one database. Passwords, codes and sign-in tokens are stored only as hashes. |
| Someone registers with another person's email  | An account needs a code sent to that address. The server remembers the proof; the page cannot claim it.                                     |
| Guessing codes or passwords                    | A code works once, for 10 minutes and 5 attempts. Requests are limited per address and per email.                                           |
| Stealing a sign-in                             | Cookies are unreadable to page scripts and, over HTTPS, sent only over HTTPS. A password change ends every session.                         |
| Opening someone else's unfinished registration | Drafts, chats and photos are found only together with the secret cookie of the browser that made them.                                      |
| Requests from other websites                   | Cross-site writes are refused, and pages cannot be shown inside other sites.                                                                |
| Harmful scripts on a page                      | The content policy allows only the site's own scripts.                                                                                      |
| Tricking the AI                                | AI output passes a field list and the same checks as the form. It cannot verify, save or complete anything.                                 |
| Large AI bills                                 | Limits per person, per address and per day (`AI_DAILY_TOKEN_LIMIT`).                                                                        |
| Members' details shown too widely              | Real accounts appear only to signed-in people and only by each member's own choice. See `registration-architecture.md`.                     |
| Harmful dependencies                           | Locked versions, install scripts off in Docker and CI, weekly updates that wait 7 days, and scans on every change.                          |
| A break-in to the container                    | No administrator rights, no shell, read-only files, memory and process limits.                                                              |

## Logging

- Log what failed, never who or with what. Use `logError(context, error)`, which keeps only the kind of error.
- Never log names, contact details, messages, codes, passwords, tokens, prompts, AI replies or connection addresses.
- `APP_ENV=local` prints one-time codes. It is ignored on Vercel. Never set it on any other real site.
- **Database validators are an exception.** When a write breaks a rule, MongoDB saves it but copies the _whole document_, including personal details and the password hash, into its own log. The rules cover only what the app always writes, so this should not happen. If "Document would fail validation" appears, fix the cause and treat that log as personal data.

## Checks on every change

CI runs type checks, tests against a real MongoDB, `npm audit`, gitleaks, CodeQL and Trivy, then starts the Docker setup. gitleaks has an extra rule for MongoDB addresses, which its standard rules miss.

To check for secrets before committing:

```bash
docker run --rm -v "$PWD:/repo:ro" zricethezav/gitleaks dir /repo -c /repo/.gitleaks.toml --redact
```

## Not covered

- **The database password in public git history.** Only replacing it helps; see `deployment.md`.
- Two-step sign-in, alerts about new sign-ins, and locking an account after an attack.
- Checking that someone really is a Rotary member. A proven email address is enough to register.
- An administrator's view, or a record of who looked at which profile.
- Attacks that flood the site. This is left to Vercel or your own proxy.
- Encryption of individual fields. Anyone with database access can read profiles.
- What AI, email and hosting providers do with the text they receive.
- The mobile app's own code, and a test by outside specialists.

## Reporting a problem

Tell the project owner privately. Do not open a public issue.
