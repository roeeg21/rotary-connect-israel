# Registration, accounts and search: how the parts fit

Shared rules for everyone working on this code. Change a contract here and in code together.

## Principles

- The server decides everything. A page never tells the server who it is, what is verified, or who owns a record.
- AI only turns free text into field updates. Ordinary code decides what is missing, asks, validates, saves and completes. AI output never reaches the database without passing the field whitelist and schemas.
- Accounts exist only after `finishRegistration` in `src/lib/accounts.server.ts`. There is no other way to create one.
- Personal details, messages, codes, transcripts, prompts and AI replies are never logged. Use `logError(context, error)`; it records only the kind of error.

## Building blocks (`src/lib`)

| File | Gives you |
| --- | --- |
| `mongo.server.ts` | `getCollection(name)`, `withTransaction(work)`, all collection names and `INDEXES`. The only file that connects to MongoDB. |
| `http.server.ts` | `PublicError(code, message, status)`, `errorResponse`, `readJson`/`readBody` with byte limits, `assertSameOrigin`, `clientAddress`, `logError` |
| `rate-limit.server.ts` | `LIMITS`, `enforceIpLimit(limit)`, `enforceLimit(limit, subject)` |
| `registration-owner.server.ts` | `requireRegistrationOwner()`: hash of the HttpOnly cookie that owns this browser's unfinished registration |
| `session.server.ts` | `getSession()`, `requireSession()`, `startSession`, `endSession`, `endAllSessions` |
| `safely.server.ts` + `server-result.ts` | Server functions return `Result<T>`: `{ok:true,data}` or `{ok:false,code,message}` |
| `ai-budget.server.ts` | `assertAiBudget()` before and `recordAiUsage(...)` after every AI call |
| `registration-input.ts` | `sanitizeDraftData`, `validateRegistration`, `privacyChoicesSchema` |
| `registration-mapping.ts` | `chatToRegistrationData(state)`: chat answers in the same shape as the form |
| `accounts.server.ts` | `finishRegistration`, sign-in, privacy, deletion, `getSignedInUser`, `UserDocument` |
| `photos.server.ts` | `attachOwnerPhoto(ownerHash, userId, tx?)`, `deleteUserPhotos(userId, tx?)` |
| `search-index.server.ts` | `enqueueSearchSync(userId, tx?)`, `runDueSearchJobs(limit?)` |

## Finishing a registration (chat and form)

1. The chat reaches the summary and the person confirms, or the form reaches its last step.
2. `FinishRegistration` (`src/components/registration/FinishRegistration.tsx`) emails a 6-digit code, then asks for a password, privacy choices and consent.
3. `completeRegistration` loads the answers from the database by owner cookie, validates them, and in one transaction saves the account, attaches the photo, queues search indexing and stores a completion record. Repeating the request returns the same account.

`FinishRegistration` props: `{ email: string; source: {type:"form",draftId} | {type:"chat",sessionId}; hasFamily: boolean; beforeSubmit?: () => Promise<void>; onEditEmail: () => void; onDone: (account: AccountView) => void }`

## Who can see what

- The people in `src/data` are fictional demo people. They stay visible to everyone, including guests and the mobile app.
- Real accounts are shown only to signed-in people, only with `privacy.allowSearch`, and never include date of birth, age, password data, consent, military details or street-level location. Email, phone and family appear only with their own privacy choice.
- Children under 28 are never stored or shown.

## Limits and settings

All server settings are listed in `.env.example`. New settings go there with a safe default.
