# Job map

All API routes use the `/api` prefix. Workers run in the same NestJS process.

## Queues

| Queue | Producer | Worker | What it does |
| --- | --- | --- | --- |
| `payment-events` | `DpoService.handleCallback` | `PaymentCallbackProcessor` | Runs `DpoService.processCallback`. |
| `package-events` | `PackagesService.book` | `PackageHoldProcessor` | Expires one package hold after its 10-minute window. |
| `notification-events` | Booking, package, payment and receipt code | `NotificationEventsProcessor` | Writes in-app notifications and sends email. |
| `receipt-events` | Payment and booking code | `ReceiptEventsProcessor` | Builds the PDF and HTML receipt, then emails the guest. |

## Jobs

| Job | Queue | Data | Producer | Consumer action |
| --- | --- | --- | --- | --- |
| `payment-callback` | `payment-events` | DPO callback payload | `DpoService.handleCallback` | Reads and updates the payment. |
| `package-hold-expired` | `package-events` | `{ packageBookingId }` | `PackagesService.book` | `PackagesService.expireHold`. |
| `booking-created-notification` | `notification-events` | `{ bookingId }` | `BookingsService.create` | Guest and host "booking received" message and email. |
| `booking-confirmed-notification` | `notification-events` | `{ bookingId }` | `BookingsService.create` (simulated payment) | Guest and host "booking confirmed" message and email. |
| `booking-cancelled-notification` | `notification-events` | `{ bookingId, cancelledBy }` | `BookingsService.cancel` | Guest and host cancellation message and email. |
| `booking-status-updated-notification` | `notification-events` | `{ bookingId, status }` | `BookingsService.updateStatus` | Guest status email. |
| `booking-checked-in-notification` | `notification-events` | `{ bookingId }` | `BookingsService.checkIn` | Guest "check-in completed" message. |
| `booking-checked-out-notification` | `notification-events` | `{ bookingId }` | `BookingsService.checkOut` | Guest "check-out completed" message. |
| `booking-hold-expired-notification` | `notification-events` | `{ bookingId }` | `BookingsService.expireHold` and the booking expiry cron | Guest and host hold-expired message. |
| `payment-succeeded` | `notification-events` | `{ bookingId }` | `DpoService.processCallback` | Guest and host paid-booking message. |
| `payment-failed` | `notification-events` | `{ bookingId }` | `DpoService.processCallback` | Guest retry message and email. |
| `payment-late` | `notification-events` | `{ bookingId }` | `DpoService.processCallback` | Guest late-payment message. |
| `package-payment-succeeded` | `notification-events` | `{ packageBookingId }` | `DpoService.processPackageCallback` | Guest and included hosts package-paid message. |
| `package-payment-failed` | `notification-events` | `{ packageBookingId }` | `DpoService.processPackageCallback` | Guest retry message. |
| `package-payment-late` | `notification-events` | `{ packageBookingId }` | `DpoService.processPackageCallback` | Guest late-payment message. |
| `package-hold-expired-notification` | `notification-events` | `{ packageBookingId }` | `PackagesService.expireHold` and the package expiry cron | Guest package-hold-expired message. |
| `generate-receipt` | `receipt-events` | `{ bookingId }` | `DpoService.processCallback` and `BookingsService.checkOut` | Builds the PDF and HTML, emails the guest, then adds `receipt-ready-notification`. |
| `generate-package-receipt` | `receipt-events` | `{ packageBookingId }` | `DpoService.processPackageCallback` | Builds the package receipt, emails the guest, then adds `package-receipt-ready`. |
| `receipt-ready-notification` | `notification-events` | `{ bookingId }` | `ReceiptEventsProcessor` | Guest and host "receipt ready" message. |
| `package-receipt-ready` | `notification-events` | `{ packageBookingId }` | `ReceiptEventsProcessor` | Guest and host package "receipt ready" message. |

## Flows

### 1. Guest creates a booking

1. `POST /api/bookings` writes the booking, its type row, the inventory update and the property status in one transaction.
2. It adds `booking-created-notification`.
3. The notification worker reads the booking and sends the guest and host messages.

A simulated payment uses `booking-confirmed-notification` instead.

### 2. Guest pays

1. `POST /api/payments/dpo/initiate` writes an `UNPAID` payment and the provider token.
2. The DPO webhook adds `payment-callback`.
3. `PaymentCallbackProcessor` runs `DpoService.processCallback`.
4. The payment transaction updates the payment row. It also calls the booking or package service to confirm the booking.
5. The callback adds `payment-succeeded` (or `payment-late` or `payment-failed`) and `generate-receipt`.
6. The notification worker sends the paid message. The receipt worker generates the PDF, emails it, then adds `receipt-ready-notification`.
7. The notification worker sends the guest and host "receipt ready" message.

Package payments follow the same path with `package-*` jobs.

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

- The booking cron runs every minute and claims expired `PENDING` bookings. For each claimed booking it reopens inventory and adds `booking-hold-expired-notification`.
- The package cron runs every minute and calls `expireHold`. The package hold job also runs after the 10-minute delay.
- A DPO initiate call also expires a hold that is already past its window.

## Notes

- All jobs use a stable `jobId`. A repeat add does not create a second job.
- Default retry is 5 attempts with exponential backoff. Payment callbacks use 8 attempts.
- Email is disabled when `NODE_ENV` is not `production`.
- The remaining coupling is in the payment callback: it still calls the booking or package service inside its transaction to confirm the booking.
