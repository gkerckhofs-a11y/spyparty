# Spy Party Light / Special Edition

V1 implementation, isolated from the classic game. Public player routes are `/light/`, `/event/{eventId}`, `/light/#dossier/{eventId}`. Organizer: `/light/#org`. Projection: `/light/#results/{eventId}`.

## Product decisions

- Event creation produces a unique human-readable slug with a random suffix and a copyable enrolment URL.
- Latest requirement supersedes passwordless links: participants create/sign in to a Firebase email/password account. Minimum password length is Firebase's six characters; no additional composition rule in this app. Firebase verification protects manually enrolled identities. Password reset uses Firebase's native email action handler, never a custom password database. Passwords do not enter Functions, Firestore, application logs, email queues or organizer screens.
- Same email within one event always resolves to the existing participant. A duplicate public enrolment response never discloses agency, role or existence. Email/password accounts are project-wide; event identities remain separate.
- Before the start, self-enrolled players default to absent until checked in. Manual registration offers a presence checkbox. During play, new manual or form enrolments default to present and appear unidentified on all boards. The organizer can reopen or close the form during play; manual additions remain possible with the form closed.
- “Retirer” marks a player absent, removes them from all boards and excludes them from scoring. Identity/agency/history remain. Restoring presence resets all hypotheses concerning that person. Presence freezes at closure.
- A player cannot place, move or clear their own row. An authenticated teammate must classify them. Plan at least two present per agency.
- Each unsealed dossier includes one private clue naming a rival agency and one of its signals. Within each team of nine consecutive registrations all nine combinations occur once. Absences do not change clues.
- Closed scores remain frozen. Deploy the updated Light API with the UI. Hosting alone cannot enforce the rule.
- Complete enemy-agency bonus requires an exact nonempty set: every present real member in the correct column and no present impostor. Own-agency members still count for normal correct-placement points. Base points and complete-agency bonus are independently configurable before play.
- Closing is atomic and idempotent. The final state, locked boards and scores commit together. Ties use completed enemy agencies, then shared ranks. Separate organizer declassification reveals actual agencies after closure.
- UI is French, immersive, second person “vous”, using original protocol fields and original `/assets/legacy/agency-*` images plus `/assets/missions/M14_Infiltration.png`.

## Isolation / security

`lightEvents/{id}` is a private transaction aggregate: metadata, participants, protocols, target cycle, roles, four hypothesis maps and frozen results. V1 deliberately keeps the canonical state in one document so registration balancing, simultaneous edits, roster changes and closure share a single serialization boundary. Technical capacity is configurable from 1 to **500**, keeping normal aggregate documents within Firestore's document size limit. This is not a gameplay minimum. High-load contention may require a retry; do not claim a large production load test from the emulator checks.

Derived paths:

- `lightEvents/{id}/public/info`: allowlisted event metadata only.
- `lightEvents/{id}/public/results`: closed flag, then ranking; actual names/agencies/roles only after explicit declassification.
- `lightEvents/{id}/boards/{agency}`: current present roster names/IDs and that agency's hypotheses, never real agency or edit author.
- `lightEvents/{id}/access/{uid}`: private server-written membership for Firestore authorization, never client-readable (including before unsealing).
- `lightEvents/{id}/emails/{mailId}`: private delivery queue, no role or protocol.
- `lightRateLimits/{hash}`: public registration rate counter with expiry timestamp; configure Firestore TTL on `expiresAt` if desired.

All state writes go through `lightApi`. Organizer operations require the existing `organizer == true` custom claim. Participant identity is derived from Firebase UID, never a requested agency/participant parameter. Players cannot directly read the aggregate, email queue, membership records, master protocols or another agency's board. A verified Firebase email is required for dossier/board access. Address edits revoke the former UID's membership and require the new owner to claim the existing identity.

The classic `agencies` collection previously exposed master protocols to all signed-in users. Its rule is tightened to organizer-only; the existing classic player UI gets its own recognition protocol through its player record, not a direct agencies query. No classic session/runtime/score writes are introduced. Functions index only adds the isolated Light exports.

## Email configuration

Firebase Auth handles email verification and password reset. The custom confidential enrolment email uses a provider-independent SMTP adapter via Nodemailer. Configure **one JSON Secret Manager value** named `LIGHT_MAIL_CONFIG` (never commit credentials):

```json
{
  "from": "SPY PARTY <Guillaume@leludificateur.be>",
  "transport": {
    "host": "your-provider-smtp-host",
    "port": 465,
    "secure": true,
    "auth": {"user": "your-smtp-user", "pass": "your-smtp-password"}
  }
}
```

Use the provider's documented TLS port/security combination. No provider is selected or paid for by this code. Set `LIGHT_PUBLIC_ORIGIN` to the deployed/custom HTTPS origin if it differs from the Firebase default `${GCLOUD_PROJECT}.web.app`.

`lightDeliverEmail` claims a queue document, sends once, records `SENT` or `FAILED`, and updates the latest participant email status. A failure preserves participant, agency and role. Organizer resend creates a new job for that same participant; a 60-second cooldown limits repeated resend/duplicate-registration mail. A crash after SMTP acceptance cannot guarantee exactly-once delivery (SMTP has no atomic commit with Firestore); automatic trigger retry is off to avoid blind duplicate sending. A stranded pending/sending job can be resent manually. “Envoyé” means SMTP accepted, not inbox delivery or bounce tracking.

The user selected Guillaume@leludificateur.be as the sender. It is the adapter default unless explicitly overridden in the secret. No SMTP account credential has been supplied for this implementation. Live transactional delivery must be configured and tested before event use.

## Install / validation

Node 22, Java 21 for Firestore Emulator:

```sh
npm ci --prefix functions
npm ci
npm test
npm run test:emulators
```

The suites cover pure game rules, callable authorization/serialization (test adapter), actual Firestore security rules, two independent realtime clients, real simultaneous transaction writes, closure, native password reset and verified account recovery. Tests use `demo-spy-light` and fictitious `example.test` addresses, never production data or real outgoing mail.

For local **visual-only** fixtures, run `npm run preview:fixture`; it writes `dist/`, never `public/`. Those fixtures are explicitly labelled as fictitious and must not be deployed. The preview generator reuses original protocol literals from the server; fixture data is outside production Hosting's public directory. Existing images can be copied from `public/assets/` into `dist/assets/` for preview.

Browser QA performed on fixture UI: event welcome/registration, black mission, touch assignment, organizer console, 390px responsive layout. This does not replace the requested final rehearsal on multiple physical phones and live email delivery.

## Deployment

1. Enable Firebase Authentication Email/Password (Google organizer login stays enabled). Enable a provider password policy only if intentionally wanted; the UI promises free composition, six-character minimum.
2. Set `LIGHT_MAIL_CONFIG` through Secret Manager / `firebase functions:secrets:set LIGHT_MAIL_CONFIG` without printing credentials. Configure the sender with its provider.
3. Run tests, then deploy from the full repository checkout (existing assets must be present):

```sh
firebase deploy --project spy-party-b48ad --only functions:lightApi,functions:lightDeliverEmail,firestore:rules,hosting
```

Only the two Light functions are selected; this avoids redeploying unrelated classic handlers. Review the complete Hosting tree before deployment. Do not deploy a partial reconstructed checkout or `dist/` fixtures.

4. Open `/light/#org`, create a named test event, copy its registration link, test email/password/verification/reset on two accounts, mark presence, set Ready, start, edit the same board on multiple phones, add/retire a participant, close and declassify.
5. Check failed resend, sealed dossier, private clue, disabled own row and actual inbox receipt before a client event.

## Current verification boundary

Implementation and automated checks are prepared. Email/password provider activation has been verified in the existing Firebase console. Production publication and custom SMTP delivery are **not** claimed by these source files. Cloud Shell was unavailable in the working browser during this implementation; no local Firebase CLI account was authorized. The final multi-phone production rehearsal remains required.

### Light themes

Choose Spy Party, High Noon or Cosa Nostra when creating a session. Existing events default to Spy Party. The internal team IDs remain stable across themes. The private server protocols and invitations use the selected setting. The player interface, organizer and results use the corresponding emblems.

| Internal ID | High Noon | Cosa Nostra |
| --- | --- | --- |
| SIS | Les Coyotes | Cosa Nostra |
| CIA | Les Desperados | Camorra |
| KGB | Les Dalton | Triades |
| SDECE | Les Shérifs | Bratva |

Run `npm run preview:fixture -- western` or `npm run preview:fixture -- mafia` for local fixtures. Publish both Light functions (API and email delivery) and the client together.
