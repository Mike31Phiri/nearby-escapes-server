# Job map

All API routes use the `/api` prefix. Workers run in the same NestJS process.

## Queues

| Queue | Producer | Worker | What it does |
| --- | --- | --- | --- |
| `payment-events` | `DpoService.handleCallback` | `PaymentCallbackProcessor` | Runs `DpoService.processCallback`. |
| `booking-events` | `DpoService.processCallback` | `BookingEventsProcessor` | Confirms one paid booking, then adds its notification and receipt jobs. Also ends one expired hold. |
| `package-events` | `PackagesService.book`, `DpoService.processPackageCallback` | `PackageEventsProcessor` | Expires one package hold, or confirms one paid package booking. |
| `notification-events` | Booking and package code | `NotificationEventsProcessor` | Writes in-app notifications and sends email. |
| `receipt-events` | Booking and package code | `ReceiptEventsProcessor` | Builds the PDF and HTML receipt, then emails the guest. |

## Jobs

| Job | Queue | Data | Producer | Consumer action |
| --- | --- | --- | --- | --- |
| `payment-callback` | `payment-events` | DPO callback payload | `DpoService.handleCallback` | Reads and updates the payment. |
| `booking-confirm-paid` | `booking-events` | `{ bookingId, paidAt, transToken }` | `DpoService.processCallback` | `BookingsService.confirmPaid`: writes `CONFIRMED` and `PAID` on the booking, then adds `booking-confirmed-notification` and `generate-receipt`. If the hold already closed, adds `payment-late` instead. |
| `package-confirm-paid` | `package-events` | `{ packageBookingId, paidAt, transToken }` | `DpoService.processPackageCallback` | `PackagesService.confirmPaid`: writes `CONFIRMED` and `PAID` on the package booking and its items, then adds `package-confirmed-notification` and `generate-package-receipt`. If the hold already closed, adds `package-payment-late` instead. |
| `booking-hold-expired` | `booking-events` | `{ bookingId }` | `BookingsService.create` (delay 10 minutes) | `BookingsService.expireHold`: writes `FAILED` and restores inventory when the booking is still `PENDING` and `UNPAID`. |
| `package-hold-expired` | `package-events` | `{ packageBookingId }` | `PackagesService.book` | `PackagesService.expireHold`. |
| `booking-created-notification` | `notification-events` | `{ bookingId }` | `BookingsService.create` | Guest and host "booking received" message and email. |
| `booking-confirmed-notification` | `notification-events` | `{ bookingId, bookingRef, guestId, hostId }` | `BookingsService.create` (simulated payment) and `BookingsService.confirmPaid` | Guest and host "booking confirmed" message and email. |
| `booking-cancelled-notification` | `notification-events` | `{ bookingId, cancelledBy }` | `BookingsService.cancel` | Guest and host cancellation message and email. |
| `booking-status-updated-notification` | `notification-events` | `{ bookingId, status }` | `BookingsService.updateStatus` | Guest status email. |
| `booking-checked-in-notification` | `notification-events` | `{ bookingId }` | `BookingsService.checkIn` | Guest "check-in completed" message. |
| `booking-checked-out-notification` | `notification-events` | `{ bookingId }` | `BookingsService.checkOut` | Guest "check-out completed" message. |
| `booking-hold-expired-notification` | `notification-events` | `{ bookingId }` | `BookingsService.expireHold` and the booking expiry cron | Guest and host hold-expired message. |
| `payment-failed` | `notification-events` | `{ bookingId }` | `DpoService.processCallback` | Guest retry message and email. |
| `payment-late` | `notification-events` | `{ bookingId }` | `BookingsService.confirmPaid` | Guest late-payment message. |
| `package-confirmed-notification` | `notification-events` | `{ packageBookingId, bookingRef, guestId }` | `PackagesService.confirmPaid` | Guest and included hosts package-paid message. |
| `package-payment-failed` | `notification-events` | `{ packageBookingId }` | `DpoService.processPackageCallback` | Guest retry message. |
| `package-payment-late` | `notification-events` | `{ packageBookingId }` | `PackagesService.confirmPaid` | Guest late-payment message. |
| `package-hold-expired-notification` | `notification-events` | `{ packageBookingId }` | `PackagesService.expireHold` and the package expiry cron | Guest package-hold-expired message. |
| `generate-receipt` | `receipt-events` | `{ bookingId }` | `BookingsService.confirmPaid` and `BookingsService.checkOut` | Builds the PDF and HTML, then emails the guest. |
| `generate-package-receipt` | `receipt-events` | `{ packageBookingId, bookingRef }` | `PackagesService.confirmPaid` | Builds the package receipt and emails the guest. |

## Flows

### 1. Guest creates a booking

1. `POST /api/bookings` writes the booking, its type row, the inventory update and the property status in one transaction.
2. It adds `booking-created-notification`.
3. The notification worker reads the booking and sends the guest and host messages.

A simulated payment uses `booking-confirmed-notification` instead.

### 2. Guest pays

1. `POST /api/payments/initiate` starts the payment on the chosen gateway (`dpo`, `airtel`, `mtn` or `eskrow`) and writes an `UNPAID` payment with the provider reference.
2. The DPO webhook adds `payment-callback`.
3. `PaymentCallbackProcessor` runs `DpoService.processCallback`.
4. The payment transaction writes only the payment row. On a successful payment it adds `booking-confirm-paid` to `booking-events`.
5. `BookingEventsProcessor` calls `BookingsService.confirmPaid`. It writes `CONFIRMED` and `PAID` on the booking in one transaction.
6. After the booking write, it adds two jobs: `booking-confirmed-notification` to `notification-events` and `generate-receipt` to `receipt-events`.
7. The notification worker sends one confirmation to the guest and host. The receipt worker builds the PDF and emails it.

Package payments follow the same path with `package-confirm-paid`, `package-confirmed-notification` and `generate-package-receipt`.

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

- Each payment worker run writes one payment row and adds one confirm job. The job has a stable `jobId`, so a repeat add does not create a second job.
- The booking worker is the only worker that writes the booking row for a payment. It adds one notification job and one receipt job only when the booking changes to `CONFIRMED`.
- The receipt worker does not add notification jobs. The notification worker runs once per successful booking.

## Notes

- All jobs use a stable `jobId`. A repeat add does not create a second job.
- Default retry is 5 attempts with exponential backoff. Payment callbacks use 8 attempts.
- Email is disabled when `NODE_ENV` is not `production`.
- The payment service still calls `expireHold` on booking and package services in the initiate path when a hold is already past its window.
