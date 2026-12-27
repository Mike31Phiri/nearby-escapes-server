# Booking hold flow

One booking goes through these steps:

1. `POST /api/bookings` takes the inventory and writes the booking.
2. The server adds a delayed 10-minute job to Redis.
3. The guest may send `PATCH /api/bookings/:id` to change details.
4. A paid payment moves the booking to `CONFIRMED`.
5. If the timer fires while the booking is still `UNPAID`, the booking becomes
   `FAILED` and the inventory goes back.

## States

| State       | Meaning                                              |
| ----------- | ---------------------------------------------------- |
| `PENDING`   | The hold is open. Inventory is taken.                |
| `CONFIRMED` | Payment is `PAID`. The booking stays.                |
| `FAILED`    | The 10-minute hold ended before payment.             |
| `CANCELLED` | A guest, host, or admin released the hold.           |
| `EXPIRED`   | Old name for a closed hold. Nothing new writes it.   |

## Atomic steps

All of these run inside one database transaction.

**Take inventory**

- Stay: `SELECT ... FOR UPDATE` on the `StayInventory` rows. The overlapping
  booking count is read under the lock. A unit with free capacity is used.
- Experience: `UPDATE "ExperienceSlot" SET available = available - guests,
  booked = booked + guests WHERE id = ... AND available >= guests`. The update
  must change one row.
- Transport: the same conditional update on `TransportInventory`.

The write happens before the booking row. If the transaction fails, the
database rolls the update back.

**Check for a match**

The request carries `idempotencyKey`. Before it takes inventory, the server
looks for a booking with the same `guestId` and `idempotencyKey`.

- Same listing: the server returns that booking and takes nothing.
- Other listing: `409 Conflict`.

Two requests with the same key can pass the check together. Then the unique
index `(guestId, idempotencyKey)` lets one write only. The loser gets `P2002`,
its transaction rolls back, and the server returns the winner's booking.

**Write the booking**

`Booking.status = PENDING`, `paymentStatus = UNPAID`, `expiresAt = now + 10m`.

**Add the timer**

After the commit, the server adds `booking-hold-expired` to the
`booking-events` queue with `delay = expiresAt - now` and
`jobId = booking-hold-expiry-<bookingId>`. Redis keeps the timer.

## PATCH details

`PATCH /api/bookings/:id` accepts `customerName`, `customerPhone`,
`customerEmail`, `specialRequests`, and `expectedUpdatedAt`.

The update is one conditional statement:

```sql
UPDATE "Booking"
SET ...
WHERE id = $1 AND "guestId" = $2 AND status = 'PENDING'
  AND "expiresAt" > now()
  AND ($3 IS NULL OR "updatedAt" = $3)
```

- 0 rows: `409 Conflict`. The hold ended, the booking changed, or the user is
  not the guest.
- `expectedUpdatedAt` checks the version. A stale PATCH cannot overwrite a
  newer one.

Guest count, dates, and price cannot change. They hold inventory.

## Hold expiry

`bookings.expireHold` runs one transaction:

```sql
UPDATE "Booking" SET status = 'FAILED', "expiresAt" = NULL
WHERE id = $1 AND status = 'PENDING'
  AND "paymentStatus" = 'UNPAID' AND "expiresAt" <= now()
```

- 1 row: this caller owns the reversal. It restores inventory in the same
  transaction and syncs the property status. After the commit it adds
  `booking-hold-expired-notification`. The guest gets a failed message.
- 0 rows: someone else already changed the booking. Do nothing.

## Races

**Payment at the same moment as the timer**

`confirmPaid` and `expireHold` both use a conditional update on the same row.
Postgres locks the row, so one wins.

- Payment wins: booking is `CONFIRMED`/`PAID`. The timer update changes 0 rows
  and restores nothing.
- Timer wins: booking is `FAILED`. `confirmPaid` changes 0 rows and adds
  `payment-late`, so the money needs a refund.

**Two identical booking requests**

The duplicate check and the unique index handle it. Only one booking and one
inventory deduction exist.

**PATCH on an expired or failed hold**

The `status = 'PENDING'` and `expiresAt > now()` conditions fail. The guest
gets `409 Conflict` and must start a new booking.

**Timer job is lost**

The cron `expire-pending-holds` runs every minute and calls `expireHold` for
each overdue `PENDING` booking. It is safe to run twice because the update is
conditional.

## Recovery

- Payment arrives after `FAILED`: `payment-late` notification plus a manual
  refund.
- Payment row written but booking still `PENDING`: run `booking-confirm-paid`
  again. The job is idempotent.
- Inventory count looks wrong: compare `available + booked` with `total`. All
  changes are conditional updates, so a count above `total` means a double
  restore, not a double take.
