# LendLoop

A tool-lending board for one neighbourhood. Neighbours list tools they are
willing to lend, ask to borrow from each other, and the chasing is handled by
scheduled automation rather than by people.

Built for the Fluence International take-home. Stack is as specified: Next.js
App Router, Clerk, Convex, n8n, TypeScript.

**Live sandbox: https://lendloop-sandbox.netlify.app**

The product itself needs a Convex deployment and Clerk keys, so it cannot be
hosted as an anonymous demo. The sandbox is the next most useful thing: it
imports `shared/policy.ts` and `shared/signing.ts`, the same modules that guard
the Convex functions, and runs them in your browser. You can switch who is
calling and watch the authorisation verdict change, sign a webhook payload and
then tamper with it, replay it outside the window, or send the same reminder
write-back twice and watch the idempotency ledger refuse the duplicate. Nothing
on that page is a mock of the logic; it is the logic.

---

## Contents

1. [Running it locally](#running-it-locally)
2. [Environment variables](#environment-variables)
3. [Architecture](#architecture)
4. [The shared modules, and why they are shared](#the-shared-modules-and-why-they-are-shared)
5. [Security decisions](#security-decisions)
6. [Data minimisation](#data-minimisation)
7. [The automation, and why it is safe to retry](#the-automation-and-why-it-is-safe-to-retry)
8. [What I would change to run this in production](#what-i-would-change-to-run-this-in-production)

---

## Running it locally

There are three pieces: the Next.js app, the Convex deployment, and n8n in
Docker. Start them in that order, because n8n needs the Convex site URL and
Convex needs the n8n webhook URL.

### 1. Install

```bash
npm install
```

### 2. Convex

```bash
npx convex dev
```

On first run this creates a deployment, writes `NEXT_PUBLIC_CONVEX_URL` into
`.env.local`, and generates `convex/_generated`. Leave it running; it watches
the `convex/` directory.

### 3. Clerk

Create an application at dashboard.clerk.com, then add a JWT template named
exactly `convex` (Clerk has a Convex preset). Copy the keys into `.env.local`:

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
```

Tell Convex which issuer to trust. This is set on the deployment, not in a
file, so it never reaches the repository:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
```

### 4. The shared secret

One secret signs traffic in both directions. Generate it once and set the same
value in both places.

```bash
SECRET=$(openssl rand -hex 32)
npx convex env set N8N_SHARED_SECRET "$SECRET"
echo "N8N_SHARED_SECRET=$SECRET" >> .env
```

### 5. n8n

```bash
cp .env.example .env     # then fill in the values
docker compose up -d
```

n8n is at http://localhost:5678. Import all three files from `n8n/`:

- `01-request-notification.workflow.json`
- `02-overdue-reminders.workflow.json`
- `03-error-handler.workflow.json`

Activate the first two. The third needs no activation; it is referenced by name
as the `errorWorkflow` on the other two.

Then point Convex at the webhook:

```bash
npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop-request
```

If Convex is deployed in the cloud it cannot reach `localhost`, so for an
end-to-end test either use an n8n Cloud instance or expose the local one with a
tunnel and use that URL instead.

### 6. The app

```bash
npm run dev
```

http://localhost:3000. The first account to sign in becomes the admin; see the
bootstrap note under [Security decisions](#security-decisions).

### Tests

```bash
npm test
```

The signing code exists twice: in `convex/lib/hmac.ts` using Web Crypto,
because that is what runs inside a Convex isolate, and inside the n8n Code
nodes using `node:crypto`. If those two ever disagree by one byte the whole
integration fails closed, at run time rather than at build time. `tests/hmac.test.mjs`
asserts that they produce an identical signature, and that a tampered body, a
wrong secret and a stale timestamp are each refused.

### Checking the automation without waiting a day

The overdue workflow is on a daily schedule. To test it now, open it in n8n and
use **Execute workflow**. To create an overdue loan, approve a request whose
`endDate` is in the past.

---

## Environment variables

| Variable | Set where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk client key. Public by design. |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server key. Never sent to the browser. |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex deployment address. Public by design. |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | The only JWT issuer Convex will trust. |
| `N8N_WEBHOOK_URL` | Convex env | Where Convex posts loan events. |
| `N8N_SHARED_SECRET` | Convex env **and** `.env` | HMAC key. Must be byte-identical in both. |
| `CONVEX_SITE_URL` | `.env` | Convex HTTP endpoint base. Note `.site`, not `.cloud`. |
| `N8N_BASIC_AUTH_USER` / `_PASSWORD` | `.env` | Protects the n8n editor UI. |

Only `NEXT_PUBLIC_*` variables reach the browser, and both of those are
addresses rather than credentials. No secret is read from a file that is
committed, and none appears in the exported workflow JSON: the Code nodes read
`$env.LENDLOOP_SHARED_SECRET` at run time, so the exports are safe to put in a
public repository.

---

## Architecture

```
  Browser
    |
    |  Clerk session JWT
    v
  Next.js (App Router, all data access client-side via Convex React)
    |
    |  JWT verified by Convex on every function call
    v
  Convex  ----- scheduled action, HMAC-signed ----->  n8n webhook
    ^                                                   |
    |                                                   | notify
    |  HMAC-signed HTTP, idempotency key                 v
    +------------------------------------------------ n8n daily schedule
```

**Why authorisation lives in Convex and not in Next.js.** Every read and write
goes through a Convex function, and each one starts by resolving the Clerk
identity on the context and throwing if the caller is not allowed. The React
pages hide buttons a user cannot use, but that is presentation. If you open the
console and call `api.loans.decide` on someone else's loan, you get
`Only the lender can do that.` from the server. The route guard in
`middleware.ts` is the same kind of convenience: it keeps signed-out visitors
off `/dashboard`, and it is not what protects the data.

The helpers are in `convex/lib/rbac.ts`:

- `requireUser` resolves the token to a user row or throws.
- `requireAdmin` additionally checks the role.
- `requireToolAccess` allows the owner or an admin.
- `requireLoanAccess(ctx, id, side)` allows the two parties or an admin, and
  `side` narrows further so that approving is the lender's move while marking
  a loan returned is open to either party.

**Why ownership is never an argument.** `tools.create` takes a name, a category,
a condition and a description. It does not take an owner. The owner is read
from the verified token. The same holds for `loans.request`, where the lender
is derived from the tool rather than passed in. A mutation that accepts an
identity as a parameter is a mutation that can be lied to.

**Denormalised availability.** `tools.available` is maintained by the loan
mutations rather than computed from loans at read time, so the public board is
one index scan. The tradeoff is that the field can drift if a mutation is
changed carelessly; the production note below covers what I would add.

---

## The shared modules, and why they are shared

Two modules sit outside both `app/` and `convex/`:

- **`shared/policy.ts`** holds every authorisation decision as a pure function.
  `canDecideLoan(actor, loan)` returns `{ allowed: true }` or
  `{ allowed: false, reason }`. It has no Convex imports and does no I/O.
- **`shared/signing.ts`** holds the HMAC signing and verification, using Web
  Crypto only, which both the Convex isolate and the browser have.

`convex/lib/rbac.ts` then does the two things that genuinely need a server:
resolve the caller from the verified Clerk token, and turn a denial into a
thrown `AuthError`. The policy itself is not re-stated there.

Three things fall out of that split:

1. The decisions are testable without a deployment, which is the only reason
   the negative cases get tested at all.
2. The public sandbox exercises the real policy rather than a description of
   it, so the security claims in this README are checkable by clicking.
3. There is one place to audit when a rule changes.

`publicProjection()` lives there for the same reason. Data minimisation written
as `return { name, category }` inside one query is a habit the next query can
forget; written as a shared function with a narrow return type, widening it is
a deliberate act.

To rebuild and redeploy the sandbox:

```bash
npm run demo:build     # bundles demo/src with esbuild into demo/dist
```

`demo/dist` is a plain static directory. It was deployed by uploading that
directory; there is no server behind it.

---

## Security decisions

**Signed webhooks in both directions.** Convex to n8n and n8n to Convex both
carry `x-lendloop-signature`, an HMAC-SHA256 over `${timestamp}.${rawBody}`
using the shared secret.

Three details that matter more than the HMAC itself:

1. **The timestamp is inside the signature, not beside it.** Signing the body
   alone would produce a signature that is valid forever, so anyone who
   captured one request could replay it indefinitely. Binding the timestamp in
   and rejecting anything more than five minutes old gives a captured request a
   short shelf life.
2. **Verification happens over the raw body.** Both sides read the body as text
   and verify that exact string. Parsing to an object and re-serialising would
   verify a different string than was signed, because key order and whitespace
   are not guaranteed to survive the round trip.
3. **Comparison is constant time.** `convex/lib/hmac.ts` XOR-accumulates over
   the whole string rather than using `===`. A short-circuiting compare leaks
   the position of the first differing byte through timing, which is enough to
   recover a signature a byte at a time.

**Secrets never touch the repository.** They live in Convex environment
variables and in the n8n container's environment. The workflow JSON files read
`$env.LENDLOOP_SHARED_SECRET` at run time, so exporting a workflow exports no
credential. `.env` and `.env.local` are gitignored; `.env.example` has
placeholders only.

**Input validation at the boundary.** Convex validators reject anything with
the wrong shape before the handler runs. On top of that, category and condition
are literal unions rather than free strings, dates are checked against
`YYYY-MM-DD` and for ordering, and names and descriptions are length-bounded.
There is no raw SQL anywhere, so injection is not the relevant class of bug
here; the relevant one is a caller sending a well-formed request for something
that is not theirs, which is what the RBAC layer answers.

**The admin bootstrap is deliberately crude.** The first account to sign in
becomes the admin. That is reasonable for a take-home and wrong for production.
See the production note.

---

## Data minimisation

This is the part I would want a reviewer to look at hardest, because it is a
schema decision before it is a query decision.

**The public board returns two fields.** `tools.listPublic` is the only Convex
function reachable without a session, and it returns `name` and `category`.
Not the owner, not the description, not the condition, not even a tool id, so
there is nothing on that page that can be fed back into an authenticated query.

**Owner identity is not denormalised onto tools.** `tools.ownerId` is an
opaque reference into `users`. A public query therefore cannot leak an owner by
accident, because the field is not on the document it reads. This is why the
rule holds structurally rather than depending on every future query remembering
to strip a field.

**Members see a name, not an address.** The signed-in board shows the owner's
display name and a trusted-lender badge. You do not need a neighbour's email
address to decide whether to ask them for a hedge trimmer. Email appears in
exactly one place, on the user row, because the reminder workflow needs
somewhere to send.

**The workflows receive only what they send with.** The overdue payload is
borrower email, borrower name, tool name, due date and loan id. No lender
details, no description, no addresses. The alert in the error workflow is
narrower still: workflow name, execution id, failing node and error message,
and nothing personal, because an alert channel is usually visible to more
people than the app itself.

**Clerk subject as the join key.** `users.clerkId` holds the Clerk subject
rather than an email. Emails change and are themselves personal data; the
subject is stable and opaque.

---

## The automation, and why it is safe to retry

Two workflows, as required, plus an error handler.

### 1. Request notification (webhook)

A borrow request, an approval, a decline or a return causes Convex to schedule
an action that posts a signed payload to the n8n webhook. n8n verifies the
signature, picks the one recipient the event concerns, composes the message and
responds 200. An invalid signature gets a 401 and the workflow stops.

The notification is **scheduled rather than awaited**. A slow or down n8n
cannot fail a neighbour's borrow request: the mutation commits, and delivery is
retried separately. The action itself retries three times with exponential
backoff and records the outcome in `automationEvents` either way.

One subtlety: the signature is **not** regenerated between retry attempts. The
same timestamp is replayed on purpose, so n8n sees one logical event rather
than three, and the five minute window is wide enough to cover the whole retry
sequence.

### 2. Overdue reminders (daily schedule)

At 09:00 the workflow signs a request, fetches overdue loans from the Convex
HTTP endpoint, sends one reminder per borrower, then writes each result back.

**Idempotency.** The write-back carries
`x-lendloop-idempotency-key`, set to `loanId:YYYY-MM-DD`. Convex inserts that
key into a ledger table and treats a duplicate as a no-op that still returns
200. That is what makes n8n's retry policy safe to turn on: a retried run, or a
run triggered twice by an operator, writes once.

The key is derived rather than random, and that is the whole point. A random
key would make every retry look like a new reminder and `reminderCount` would
climb every time the network hiccuped.

**Failures are reported, not swallowed.** The send node uses
`continueErrorOutput`, and both its success and error branches feed the same
write-back. A failed send is therefore recorded against the loan as
`reminder_failed` and surfaces in the app, rather than only existing in n8n's
execution list. Both workflows also name `LendLoop - Error handler` as their
`errorWorkflow`, so an unhandled failure raises an alert.

### Bonus: automation visible in the product

`automationEvents` is append-only and rendered per loan in "My requests" and
"Incoming requests", so a borrower sees "Reminder sent 2 days ago" and a
failure is visible to the people it affects.

---

## What I would change to run this in production

**Admin bootstrap.** First-user-becomes-admin has to go. I would move the role
into Clerk's `publicMetadata`, read it from the JWT claim rather than our own
row, and grant it through Clerk's dashboard or an invitation flow. Right now a
race between two first sign-ins could in principle mint two admins; reading
role from the identity provider removes the question entirely.

**Secret rotation.** One shared secret with no versioning means rotating it
requires a synchronised change in two places and drops traffic in between. I
would add a key id to the signature header and have the verifier accept both
the current and previous key during an overlap window.

**Replay protection beyond the time window.** Five minutes is a window, not a
guarantee. I would record each `eventId` on receipt and refuse one already
seen, which closes replay inside the window too.

**The idempotency ledger needs a sweeper.** `idempotencyKeys` grows without
bound. A scheduled Convex cron deleting rows older than thirty days would do
it, since the retry horizon is minutes.

**Availability drift.** `tools.available` is maintained by hand across three
mutations. I would add a scheduled consistency check that compares it against
open loans and reports mismatches, because the failure is silent: a tool stuck
at unavailable simply stops appearing, and nobody reports a listing that
quietly vanished.

**Rate limiting.** Nothing stops a signed-in user creating ten thousand
listings. Per-user limits on `tools.create` and `loans.request`, enforced in
Convex.

**Observability.** Structured logs with a correlation id threaded from the
mutation through the action into n8n, and Sentry on both the client and the
Convex functions. At the moment a failure is visible in `automationEvents` and
in n8n's execution list, which is enough to debug and not enough to alert on
properly.

**Email.** The delivery nodes are logging stubs. In production they become a
real provider with bounce handling, and a bounce writes back as
`reminder_failed` rather than being lost.

**Tests.** `npm test` covers the cross-implementation HMAC agreement and its
negative cases, which is the piece most likely to break silently. What I would
add next is the idempotency path under a duplicate key, and one RBAC test per
rule asserting that the *wrong* caller is refused, run against a real Convex
test deployment. Negative tests are the ones that matter here, because a broken
authorisation check still returns data and still looks like it works.
