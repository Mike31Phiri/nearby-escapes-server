-- The hold timer now marks an unpaid booking as FAILED.
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'FAILED';

-- One key per checkout attempt. A retry returns the first booking.
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Booking_guestId_idempotencyKey_key"
  ON "Booking" ("guestId", "idempotencyKey");
