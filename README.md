# Blue Haven Parking Market

Implement exactly the screenshot and nothing else

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/c3a93d98-bc31-44a2-8508-b8ed852ae170).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Refund lifecycle

SmartPark refunds are created and confirmed entirely on the server. The browser
never supplies a refund amount or percentage.

### Policy

| When the booking is cancelled | Refund of the captured amount |
| --- | --- |
| Before the authoritative session start | **100%** |
| After the authoritative session start | **50%** |

- The authoritative session start is the Guard `entry_verified_at` timestamp
  when it exists, otherwise the scheduled `start_time`.
- The refund base is the actual captured amount in integer paise
  (`bookings.amount_paid_paise` and the captured Razorpay payment). It includes
  the rent, the 10% platform commission and any other captured fee.
- Existing bill calculation, pricing, commission and historical financial
  records are unchanged.

### Status model

Booking cancellation and payment/refund status are separate. A booking can be
`CANCELLED` while its refund is still `PENDING` or `PROCESSING`.

| Refund status | Meaning |
| --- | --- |
| `PENDING` | Refund row created, Razorpay call not yet made |
| `PROCESSING` | Razorpay accepted the refund but has not completed it |
| `PROCESSED` | Razorpay confirmed the refund |
| `FAILED` | Razorpay rejected or failed the refund; retry/reconcile from admin |

`bookings.payment_status` stays `PAID` for a partial refund and becomes
`REFUNDED` only when processed refunds reach the captured total. There is no
`PARTIALLY_REFUNDED` enum value; the refunded total is derived from the refund
rows. Razorpay API acceptance is **not** treated as success — terminal state
comes from the refund status/webhook.

### Flow

1. Customer cancels a paid booking from **My Bookings** (paid bookings may be
   cancelled after start; `EXITED` bookings are never cancellable).
2. `cancelBookingWithRefundFn` verifies ownership and the captured payment, then
   calls the `cancel_booking_and_create_refund` RPC. The RPC calculates the
   percentage/amount server-side, writes the booking/refund/event rows and
   enforces one active refund per booking.
3. The server calls Razorpay `POST /v1/payments/:id/refund` with a deterministic
   `X-Refund-Idempotency` key and records the returned refund id as
   `PROCESSING`. A safe 4xx marks the refund `FAILED`; a 5xx, 409, network or
   timeout marks it as reconciliation-required rather than guessing.
4. Razorpay posts `refund.created`, `refund.processed`, `refund.failed` or
   `refund.speed_changed` to `/api/razorpay/webhook`. The webhook verifies the
   signature, deduplicates through `payment_events`, and applies the
   authoritative status.
5. The customer sees the amount, percentage, status, date and Razorpay
   reference on the booking card. Owners see the refund on
   **Owner → Activity**. Admins manage refunds on `/admin/refunds`.

### Database objects

New in `drizzle/migrations/0011_refund_lifecycle.sql`:

- Tables: `booking_refunds`, `booking_refund_events` (immutable), and the
  private `refund_operation_tokens` singleton.
- Enum: `refund_status` (`PENDING`, `PROCESSING`, `PROCESSED`, `FAILED`).
- RPCs: `booking_refund_quote`, `cancel_booking_without_refund`,
  `cancel_booking_and_create_refund`, `create_booking_refund_retry`,
  `record_booking_refund_razorpay`, `apply_booking_refund_status`,
  `mark_booking_refund_failed_safe`,
  `mark_booking_refund_reconciliation_required`,
  `admin_list_booking_refunds`, `admin_booking_refund_events`.
- Triggers: refund row validation/immutability and immutable refund events.
- RLS: customers read their own refunds/events, admins read all; only the
  service role may create or mutate refunds.
- Replaced `validate_booking()`, `get_booking_qr_token()`,
  `inspect_booking_qr()`, `verify_booking_qr()` and
  `owner_parking_activity()`. A parked vehicle can still exit after a
  post-start cancellation, and direct paid cancellations cannot bypass the
  refund flow.

### Razorpay Test Mode setup

1. Create a Razorpay **Test Mode** account and use only test keys.
2. Set the server and client environment variables from `.env.example`
   (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`,
   `SUPABASE_SECRET_KEY`/`SUPABASE_SERVICE_ROLE_KEY`). Never expose the key
   secret, webhook secret or service-role key to the browser.
3. Add a webhook to `<your-app>/api/razorpay/webhook` with the same
   `RAZORPAY_WEBHOOK_SECRET`, and subscribe to:
   - `payment.captured`
   - `payment.failed`
   - `refund.created`
   - `refund.processed`
   - `refund.failed`
   - `refund.speed_changed`
4. Run the migrations in order (see below) against a non-production/Test Mode
   database, then exercise cancellation, webhook delivery, retry and
   reconciliation.

### Migration order

Apply forward-only, in order, in a non-production project:

```
0000_migration.sql
0001_migration.sql
0002_migration.sql
0003_payment_foundation.sql
0004_payment_privilege_hardening.sql
0005_payment_attempts_and_attach.sql
0006_payment_event_processing.sql
0007_payment_commission_and_amounts.sql
0008_feedback.sql
0009_guard_role.sql
0010_guard_verification.sql
0011_refund_lifecycle.sql
```

`0011_refund_lifecycle.sql` is additive and must not be applied automatically
to production. There is no `drizzle-kit push` step in the documented flow.

### Reconciliation and retry

- Duplicate requests and webhooks are idempotent: the initial refund uses
  `refund_init_<bookingId>`, retries use `refund_retry_<refundId>`, the
  database rejects duplicate idempotency keys/attempt numbers, and
  `payment_events` deduplicates webhooks.
- Missed webhooks: an admin opens `/admin/refunds`, selects the refund and uses
  **Reconcile**. The server reads the authoritative Razorpay refund status and
  applies it. If the create outcome was ambiguous, it replays the exact same
  idempotent Razorpay request.
- Failed refunds: an admin uses **Retry**. A new attempt row is created with the
  original server-calculated amount and percentage (the policy is not
  recomputed). Admins can never enter an arbitrary amount.
- Unmatched refund webhooks retry with backoff and become terminal after eight
  attempts, remaining visible for reconciliation.

### Verification

```sh
npx tsc --noEmit
npm test
npm run build
```

### Limitations

- Refunds are source-only back to the original Razorpay payment method; the app
  does not collect bank or UPI details.
- Owner payouts, Razorpay Route, linked accounts and settlements are out of
  scope.
- Test Mode only: no real payments or refunds are made by the test suite.
- Partial refunds keep `payment_status = PAID`; the full-refund transition is
  driven by processed refund totals.

