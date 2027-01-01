# Job map

All API routes use the `/api` prefix. Workers run in the same NestJS process.

## Queues

| Queue | Producer | Worker | What it does |
| --- | --- | --- | --- |
| `payment-events` | `DpoService.handleCallback` | `PaymentCallbackProcessor` | Runs `DpoService.processCallback`. |
| `booking-events` | `BookingsService.create` | `BookingEventsProcessor` | Ends one expired hold. |
| `package-events` | `PackagesService.book`, `DpoService.processPackageCallback` | `PackageEventsProcessor` | Expires one package hold, or confirms one paid package booking. |
| `notification-events` | Booking and package code | `NotificationEventsProcessor` | Writes in-app notifications and sends email. |
| `receipt-events` | Outbox publisher and booking code | `ReceiptEventsProcessor` | Builds the PDF and HTML receipt, then adds `send-receipt-email`. |
| `email-events` | Receipt worker | `EmailEventsProcessor` | Sends the receipt email to the guest only. |
| `einvoice-events` | Outbox publisher | `EinvoiceProcessor` | Creates the Zoho invoice and writes the `Invoice` or `PackageInvoice` row. |
| Postgres outbox | Payment worker, admin rebook | `OutboxPublisher` (cron every 2 s) | Moves `booking.status.Paid` and `packageBooking.status.Paid` rows to Redis. |

## Jobs

| Job | Queue | Data | Producer | Consumer action |
| --- | --- | --- | --- | --- |
| `payment-callback` | `payment-events` | DPO callback payload | `DpoService.handleCallback` | Reads and updates the payment. |
| `package-confirm-paid` | `package-events` | `{ packageBookingId, paidAt, transToken }` | `DpoService.processPackageCallback` | `PackagesService.confirmPaid`: writes `CONFIRMED` and `PAID` on the package booking and its items, then adds `package-confirmed-notification` and `generate-package-receipt`. If the hold already closed, adds `package-payment-late` instead. |
| `booking-hold-expired` | `booking-events` | `{ bookingId }` | `BookingsService.create` (delay 10 minutes) | `BookingsService.expireHold`: writes `FAILED` and restores inventory when the booking is still `PENDING` and `UNPAID`. |
| `package-hold-expired` | `package-events` | `{ packageBookingId }` | `PackagesService.book` | `PackagesService.expireHold`. |
| `booking-created-notification` | `notification-events` | `{ bookingId }` | `BookingsService.create` | Guest and host "booking received" message and email. |
| `booking-confirmed-notification` | `notification-events` | `{ bookingId }` | Outbox publisher (`booking.status.Paid`) and `BookingsService.create` (simulated payment) | Guest and host "booking confirmed" message and email. |
| `booking-cancelled-notification` | `notification-events` | `{ bookingId, cancelledBy }` | `BookingsService.cancel` | Guest and host cancellation message and email. |
| `booking-status-updated-notification` | `notification-events` | `{ bookingId, status }` | `BookingsService.updateStatus` | Guest status email. |
| `booking-checked-in-notification` | `notification-events` | `{ bookingId }` | `BookingsService.checkIn` | Guest "check-in completed" message. |
| `booking-checked-out-notification` | `notification-events` | `{ bookingId }` | `BookingsService.checkOut` | Guest "check-out completed" message. |
| `booking-hold-expired-notification` | `notification-events` | `{ bookingId }` | `BookingsService.expireHold` and the booking expiry cron | Guest and host hold-expired message. |
| `payment-failed` | `notification-events` | `{ bookingId }` | `DpoService.processCallback` | Guest retry message and email. |
| `payment-late` | `notification-events` | `{ bookingId }` | `DpoService.processCallback` | Guest late-payment message. |
| `package-confirmed-notification` | `notification-events` | `{ packageBookingId, bookingRef, guestId }` | `PackagesService.confirmPaid` | Guest and included hosts package-paid message. |
| `package-payment-failed` | `notification-events` | `{ packageBookingId }` | `DpoService.processPackageCallback` | Guest retry message. |
| `package-payment-late` | `notification-events` | `{ packageBookingId }` | `PackagesService.confirmPaid` | Guest late-payment message. |
| `package-hold-expired-notification` | `notification-events` | `{ packageBookingId }` | `PackagesService.expireHold` and the package expiry cron | Guest package-hold-expired message. |
| `generate-receipt` | `receipt-events` | `{ bookingId }` | Outbox publisher (`booking.status.Paid`) and `BookingsService.checkOut` | Builds the PDF and HTML, then adds `send-receipt-email`. |
| `send-receipt-email` | `email-events` | `{ bookingId, to, subject, html, filename, pdfBase64 }` | `ReceiptEventsProcessor` | `MailService.sendReceiptEmail` to the guest address only. |
| `generate-package-receipt` | `receipt-events` | `{ packageBookingId, bookingRef }` | `PackagesService.confirmPaid` | Builds the package receipt and emails the guest. |
| `create-einvoice` | `einvoice-events` | `{ bookingId }` | Outbox publisher (`booking.status.Paid`) | Reads the paid booking, creates the Zoho invoice, then writes the `Invoice` row. |
| `create-package-einvoice` | `einvoice-events` | `{ packageBookingId }` | Outbox publisher (`packageBooking.status.Paid`) | Reads the paid package booking, creates the Zoho invoice, then writes the `PackageInvoice` row. |

## Flows

### 1. Guest creates a booking

1. `POST /api/bookings` writes the booking, its type row, the inventory update and the property status in one transaction.
2. It adds `booking-created-notification`.
3. The notification worker reads the booking and sends the guest and host messages.

A simulated payment uses `booking-confirmed-notification` instead.

### 2. Guest pays (outbox flow)

1. `POST /api/bookings` takes `idempotencyKey` and `listingId` (plus dates and guests). One transaction takes inventory and writes the booking. The response has `success: true`, `bookingId` and the booking. A repeat with the same key returns the same booking.
2. `PATCH /api/bookings/:id` adds the guest details on the open hold.
3. `POST /api/payments` takes `bookingId` or `bookingRef` and `provider`, plus `phone` for mobile money. A gateway returns its payment page. The server writes an `UNPAID` payment with the provider reference.
4. The provider callback (`/payments/dpo/webhook`, `/payments/airtel/callback`, `/payments/mtn/callback`, `/payments/eskrow/callback`) adds one `payment-callback` job.
5. `DpoService.processCallback` runs one transaction:
   - writes the payment row (`PAID`, or `FAILED` when the provider refuses),
   - moves the booking from `PENDING` to `CONFIRMED` with `PAID` when the hold is open,
   - writes one `OutboxEvent` with `eventType = booking.status.Paid`.
   If the hold already closed, the payment becomes `LATE_UNMATCHED` with `bookingId = null` and `originalBookingId = old booking`. The booking stays `FAILED`.
6. `OutboxPublisher` is a cron job. It checks `OutboxEvent` every 2 seconds with `FOR UPDATE SKIP LOCKED`. It moves each `booking.status.Paid` row to Redis as `generate-receipt` and `create-einvoice`, then marks the row `PUBLISHED`.
7. The receipt worker builds the PDF and adds `send-receipt-email` to `email-events` with the guest email.
8. The email worker sends the receipt to the guest only.
9. The e-invoice worker reads the paid booking, asks Zoho to create the invoice, then writes the invoice ID, number and URL to the `Invoice` row.

A duplicate or out-of-order callback finds the payment already `PAID` and stops. No second outbox row is written.

### 2b. Late payment and admin rebook

1. An admin lists late payments with `GET /api/payments/late`.
2. `POST /api/payments/:id/rebook` takes the new dates and listing. The admin claims the payment (`LATE_UNMATCHED` to `RECONCILING`), creates the new booking through the normal atomic inventory path with the original guest, then in one transaction attaches the payment (`RECONCILED`), sets the new booking `CONFIRMED` and `PAID`, and writes one `booking.status.Paid` outbox row.
3. If inventory is gone or the link fails, the claim goes back to `LATE_UNMATCHED` and the new booking is cancelled. The admin picks other dates or refunds.

Package payments follow the same path with `package-confirm-paid`, `generate-package-receipt` and `create-package-einvoice`. The package e-invoice worker writes to the `PackageInvoice` row.

### 3. Cancel a booking

1. `POST /api/bookings/:id/cancel` writes the cancellation, the refund fields, the inventory restore and the property status.
2. It adds `booking-cancelled-notification`.
3. The notification worker sends the guest and host messages.

### 4. Host confirms a booking

1. `PATCH /api/bookings/:id/status` writes `CONFIRMED`.
2. It adds `booking-status-updated-notification`.
3. The notification worker sends the guest status email.

### 5. Check-in

1. `POST /api/bookings/:id/check-in` writes `CHECKED_IN` and `checkedInAt`.
2. It adds `booking-checked-in-notification`.
3. The notification worker tells the guest that check-in is complete.

### 6. Check-out

1. `POST /api/bookings/:id/check-out` writes `COMPLETED`, sets `checkedOutAt`, and reopens inventory.
2. It adds `booking-checked-out-notification` and `generate-receipt`.
3. The notification worker sends the check-out message. The receipt worker emails the receipt.

### 7. Hold expiry

- `POST /api/bookings` writes the booking and adds `booking-hold-expired` to `booking-events` with a 10-minute delay. Redis keeps the timer.
- The delayed job claims the booking with one conditional update. If it is still `PENDING` and `UNPAID`, the booking becomes `FAILED`, inventory goes back, and `booking-hold-expired-notification` tells the guest.
- The booking cron runs every minute as a safety net and calls the same `expireHold`.
- The package cron runs every minute and calls `expireHold`. The package hold job also runs after the 10-minute delay.
- Any gateway initiate call also expires a hold that is already past its window.

### 8. Job rules

- Payment settlement is one transaction: payment row, booking row and outbox row commit together.
- Redis jobs never start from the payment code for a booking payment. The outbox publisher starts the fan-out after the commit.
- The outbox publisher claims rows with `FOR UPDATE SKIP LOCKED`. A failed publish retries with a growing delay and is marked `FAILED` after 10 attempts.
- The e-invoice worker skips a booking with an existing invoice row. If Zoho fails, the job throws and BullMQ retries it.
- Job ids are stable, so a repeated publish does not add a second notification or receipt.

## Notes

- All jobs use a stable `jobId`. A repeat add does not create a second job.
- Default retry is 5 attempts with exponential backoff. Payment callbacks use 8 attempts.
- Email is disabled when `NODE_ENV` is not `production`.
- The payment service still calls `expireHold` on booking and package services in the initiate path when a hold is already past its window.
