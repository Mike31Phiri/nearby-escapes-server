-- Prevent duplicate active bookings by the same guest for a listing.
CREATE UNIQUE INDEX "uq_user_active_listing_booking"
ON "Booking" ("guestId", "propertyId")
WHERE "status" IN ('PENDING', 'CONFIRMED');
