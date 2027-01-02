# Job map

All API routes use the `/api` prefix. Workers run in the same NestJS process.

## Service boundaries

| Service | Owns | Calls |
| --- | --- | --- |
| `BookingsService` | Booking rows, inventory holds, hold expiry cron | Prisma only. Writes the `UNPAID` payment row in the booking transaction. |
| `PaymentsService` | Payment initiation, provider callbacks, settlement, late payments | Prisma, `DpoService`, gateway clients, `PackagesService.confirmPaid`. |
| `NotificationsService` | Notification rows, SSE stream | Prisma, `MailService`. |
| `OutboxService` | Outbox rows and Redis fan-out | Prisma, `receipt-events` queue. |
| `ReceiptsService` | Receipt rows, PDF build, S3 upload, admin regeneration | Prisma, `S3Service`, `receipt-events` queue. |
| `ReceiptEmailCron` | Email delivery of `AVAILABLE` receipts | Prisma, `S3Service`, `MailService`. |
| `S3Service` | Bucket upload and download | Shared by `UploadsModule`, `ReceiptsModule` and `MailModule` through dependency injection. |

## Queues

| Queue | Producer | Worker | What it does |
| --- | --- | --- | --- |
| `package-events` | `PackagesService.book`, `PackageEventsProcessor` | `PackageEventsProcessor` | Expires one package hold. |
| `notification-events` | Registration only (no active jobs) | none | Reserved. Notifications are written in the payment transaction and sent by SSE. |
| `receipt-events` | Outbox publisher and admin regenerate | `ReceiptEventsProcessor` | Writes the `Receipt` row, builds the PDF, uploads it to S3, sets `AVAILABLE` or `FAILED`. |
| Postgres outbox | `PaymentsService.settleCallback`, `PackagesService.confirmPaid`, booking rebook | `OutboxPublisher` (cron every 2 s) | Moves `booking.status.Paid` and `packageBooking.status.Paid` rows to Redis. |

## Jobs

| Job | Queue | Data | Producer | Consumer action |
| --- | --- | --- | --- | --- |
| `package-hold-expired` | `package-events` | `{ packageBookingId }` | `PackagesService.book` | `PackagesService.expireHold`. |
| `generate-receipt` | `receipt-events` | `{ bookingId }` | Outbox publisher (`booking.status.Paid`), admin regenerate | `ReceiptsService.generateAndStoreBooking`. |
| `generate-package-receipt` | `receipt-events` | `{ packageBookingId }` | Outbox publisher (`packageBooking.status.Paid`), admin regenerate | `ReceiptsService.generateAndStorePackage`. |

## Processes

### 1. Booking creation (one transaction)

1. `POST /api/bookings` writes the booking, the type row, the inventory update and one `UNPAID` `Payment` row in one transaction. `Payment.bookingId` is unique, so a booking never has two payment rows.
2. A repeat with the same `idempotencyKey` rolls back and returns the first booking.
3. `PATCH /api/bookings/:id` changes guest details on the open hold in one conditional transaction.

### 2. Payment initiation

1. `POST /api/checkout` or `POST /api/checkout/initiate` resolves the booking and checks the owner and the hold.
2. The gateway returns its reference. The booking `transToken` and the existing `Payment` row (`provider`, `providerRef`, `status = UNPAID`) are saved in one transaction. A `PAID` payment is never reset.
3. `POST /api/checkout/dpo/verify` checks the token with DPO, then calls the same settlement path as a callback.

### 3. Payment callback (one transaction, `PaymentsService.settleCallback`)

1. The provider callback (`/payments/dpo/webhook`, `/payments/airtel/callback`, `/payments/mtn/callback`, `/payments/eskrow/callback`) calls `settleCallback`.
2. A duplicate callback finds the payment `PAID` and stops. No second notification or outbox row is written.
3. A failed payment: payment `FAILED`, one guest notification row (`SYSTEM`), one `payment.status.Failed` outbox row.
4. A successful payment:
   - payment `PAID`,
   - if the booking status is not `FAILED`, `CANCELLED` or `EXPIRED`: booking `CONFIRMED` and `PAID`,
   - one notification row for the guest and one for the host,
   - one `booking.status.Paid` outbox row.
5. If the timeout cron already set the booking `FAILED`: payment `bookingId = null`, `originalBookingId = old booking`, `reconciliationStatus = LATE_UNMATCHED`, one late notification row for the guest, one `payment.status.Late` outbox row. An admin rebooks it with `POST /api/admin/payments/:id/rebook` or refunds it with `POST /api/admin/payments/:id/refund`.

### 4. Outbox fan-out

1. `OutboxPublisher` runs the `outbox-poll` cron every 2 seconds.
2. It claims `PENDING` rows with `FOR UPDATE SKIP LOCKED` and adds one `generate-receipt` or `generate-package-receipt` job with a stable `jobId`. It then marks the row `PUBLISHED`.
3. A failed add retries with a growing delay and is marked `FAILED` after 10 attempts.

### 5. Receipt worker

1. `ReceiptEventsProcessor` calls `ReceiptsService`.
2. It skips a booking that is not paid.
3. It finds the one `Receipt` row for the booking or writes it first with status `PENDING` and metadata (receipt number, guest, amount). A unique index on `bookingId` / `packageBookingId` stops a duplicate row.
4. It sets `PROCESSING`, builds the HTML and PDF, and uploads the PDF to S3 under `receipts/<receiptNo>.pdf`.
5. S3 success sets `AVAILABLE`, `s3Key`, `s3Url`, `filename`, `html`. A failure sets `FAILED` with `lastError` and throws so BullMQ retries. A row that is already `AVAILABLE` is skipped.

### 6. Receipt email cron

1. `ReceiptEmailCron` runs every 10 seconds. It reads `Receipt` rows with `status = AVAILABLE`, `emailedAt = null`, an email address, an S3 key, and fewer than 5 email attempts.
2. It claims the row with one conditional update (`emailedAt = now`) before the send, so two runs never email the same receipt.
3. It downloads the PDF from S3 and sends it to the guest with `MailService.sendReceiptEmail`.
4. A failed download or send releases the claim, adds one email attempt and records `emailLastError`.

### 7. Notification SSE

1. `GET /api/notifications/stream` (guest), the host and admin routes open a server-sent events stream.
2. The stream polls for rows with `deliveredAt = null` for the signed-in user.
3. Each row is claimed with one conditional update (`deliveredAt = now`) before it is sent. Only the call that claimed the row emits it, so a reconnect or a second tab never sends the same notification again.
4. The `Notification` row exists only once. It is written in the transaction that caused it.

### 8. Admin receipt APIs

- `GET /api/admin/receipts` lists receipts, optional `?status=FAILED`.
- `POST /api/admin/receipts/:id/regenerate` resets a receipt to `PENDING` (it clears `lastError` and `emailedAt`) and adds one receipt job with a new `jobId`. A row in `PROCESSING` returns 409.

### 9. Hold expiry

- `BookingsService` cron `expire-pending-holds` runs every minute. It sets `FAILED` on `PENDING UNPAID` bookings past `expiresAt` and restores inventory.
- `PackagesService` cron `expire-pending-package-holds` runs every minute.
- `resolvePaymentTarget` expires a hold that is already past its window.

## Notes

- All jobs use a stable `jobId`. A repeat add does not create a second job. Admin regeneration uses a new id so the job runs again.
- Default retry is 5 attempts with exponential backoff.
- Email is disabled when `NODE_ENV` is not `production`.
- The duplicate e-invoice module was removed. `ZohoService` stays in the codebase but no worker calls it now.
