# Endpoints

All routes use the `/api` prefix. Access values: Public, Guest (JWT), Host, Admin.

On booking routes, `:id` accepts the booking id or the booking reference.

## Health

| Method | Path | Access |
| --- | --- | --- |
| GET | `/health` | Public |

## Auth

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/guest/register` | Public | Create a guest account. |
| POST | `/auth/guest/verify-email` | Public | Guest verification compatibility route. |
| POST | `/auth/host/verify-email` | Public | Host verification compatibility route. |
| POST | `/auth/guest/resend-verification` | Public | Guest verification compatibility route. |
| POST | `/auth/host/resend-verification` | Public | Host verification compatibility route. |
| POST | `/auth/guest/login` | Public | Login to the guest portal. |
| POST | `/auth/host/login` | Public | Login to the host portal. |
| POST | `/auth/admin/login` | Public | Login to the admin portal. |
| POST | `/auth/logout` | Public | Clear the session. |
| GET | `/auth/me` | Guest | Current session user. |
| POST | `/auth/guest/forgot-password` | Public | Send a guest reset link. |
| POST | `/auth/host/forgot-password` | Public | Send a host reset link. |
| POST | `/auth/admin/regain-access` | Public | Send an admin reset link. |
| POST | `/auth/reset-password` | Public | Set a new password. |
| POST | `/auth/host/register` | Public | Create a host account. |

## Users

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/users` | Admin | Search users. |
| POST | `/users` | Admin | Create a user. |
| GET | `/users/profile` | Guest | Current profile. |
| PATCH | `/users/profile` | Guest | Update own profile. |
| POST | `/users/profile/avatar` | Guest | Upload avatar. |
| GET | `/users/:id` | Public | Public profile. |
| PATCH | `/users/:id` | Admin | Update a user. |
| DELETE | `/users/:id` | Admin | Soft-delete a user. |

## Listings

### Host listing chain

These routes write the creation chain table by table. All of them use a host token and only work on the host's own listing. None of them change `status`. A new listing starts as `DRAFT` and stays as it is.

| Step | Method | Path | Table |
| --- | --- | --- | --- |
| Listings | POST | `/host/listings` | `listings` plus the stay, escape or transport row. Keep `status` as saved. |
| Listings | PATCH | `/host/listings/:id` | `listings` (`title`, `city`, `currencyCode`). |
| Stay | POST | `/host/listings/:id/stay/room-types` | `RoomType` (`name`, `maxGuests`, `baseRate`, `currencyCode?`). |
| Stay | PATCH | `/host/listings/:id/stay/room-types/:roomTypeId` | `RoomType`. |
| Stay | POST | `/host/listings/:id/stay/inventory` | `StayInventory` (`roomTypeId`, `date`, `availableUnits`, `rateOverride?`). |
| Stay | PATCH | `/host/listings/:id/stay/inventory/:inventoryId` | `StayInventory`. |
| Stay | POST | `/host/listings/:id/stay/rates` | `StayRateType` (`roomTypeId`, `inventoryId?`, guest tiers). |
| Stay | PATCH | `/host/listings/:id/stay/rates/:rateId` | `StayRateType`. |
| Escape | POST | `/host/listings/:id/escape/slots` | `EscapeSlot` (`startTime`, `endTime`, `maxSpots`). |
| Escape | PATCH | `/host/listings/:id/escape/slots/:slotId` | `EscapeSlot`. |
| Escape | POST | `/host/listings/:id/escape/inventory` | `EscapeInventory` (`slotId`, `date`, `availableSpots`, `rateOverride?`). |
| Escape | PATCH | `/host/listings/:id/escape/inventory/:inventoryId` | `EscapeInventory`. |
| Escape | POST | `/host/listings/:id/escape/rates` | `EscapeRateType` (`slotId`, `inventoryId?`, guest tiers). |
| Escape | PATCH | `/host/listings/:id/escape/rates/:rateId` | `EscapeRateType`. |
| Transport | PATCH | `/host/listings/:id/transport` | `Transport` (`originName`, `destinationName`, `transportTypeName`, `vehicleTypeName`, `seatCapacity`). |
| Transport | POST | `/host/listings/:id/transport/inventory` | `TransportInventory` (`departureDatetime`, `availableSeats`, `rateOverride?`). |
| Transport | PATCH | `/host/listings/:id/transport/inventory/:inventoryId` | `TransportInventory`. |
| Transport | POST | `/host/listings/:id/transport/rates` | `TransportRateType` (`inventoryId?`, guest tiers). |
| Transport | PATCH | `/host/listings/:id/transport/rates/:rateId` | `TransportRateType`. |

Prices on these routes are whole ngwee. Repeat `roomTypeId` or `inventoryId` or `date` gives 409.

### Older listing routes

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/listings` | Public | Search listings. |
| POST | `/listings` | Host, Admin | Create a listing with its type units. |
| GET | `/listings/discover` | Public | Filter by tags and activities. |
| GET | `/listings/tags/available` | Public | List filter tags. |
| GET | `/listings/sample-images` | Public | Sample image URLs. |
| GET | `/listings/:id` | Public | Listing detail. |
| GET | `/listings/host/:hostId` | Public | Active listings for a host. |
| GET | `/listings/my-properties` | Host, Admin | Owned listings. |
| GET | `/listings/drafts` | Host, Admin | Owned drafts. |
| GET | `/listings/drafts/:id` | Host, Admin | One draft. |
| POST | `/listings/draft` | Host, Admin | Save a new draft. |
| PATCH | `/listings/:id/draft` | Host, Admin | Update a draft. |
| PUT | `/listings/:id` | Host, Admin | Update listing master data. |
| PATCH | `/listings/:id/status` | Host, Admin | Change listing status. |
| PATCH | `/listings/:id/inventory` | Host, Admin | Adjust inventory. |
| PATCH | `/listings/:id/pricing` | Host, Admin | Update pricing. |
| PUT | `/listings/:id/wizard/step/:step` | Host, Admin | Save a wizard step. |
| POST | `/listings/:id/publish` | Host, Admin | Publish a draft. |
| DELETE | `/listings/:id` | Host, Admin | Soft-delete a listing. |
| GET | `/listings/:id/tags` | Public | Property tags. |
| GET | `/listings/:id/recommendations` | Public | Property recommendations. |
| GET | `/listings/units/:unitType/:unitId/tags` | Public | Unit tags. |
| GET | `/listings/units/:unitType/:unitId/recommendations` | Public | Unit recommendations. |
| POST | `/listings/:id/tags` | Host, Admin | Add a tag. |
| PUT | `/listings/:id/tags` | Host, Admin | Replace tags. |
| DELETE | `/listings/tags/:tagId` | Host, Admin | Delete a tag. |
| POST | `/listings/:id/recommendations` | Host, Admin | Add a recommendation. |
| PUT | `/listings/:id/recommendations` | Host, Admin | Replace recommendations. |
| DELETE | `/listings/recommendations/:recId` | Host, Admin | Delete a recommendation. |
| PUT | `/listings/units/:unitType/:unitId/tags` | Host, Admin | Replace unit tags. |
| PUT | `/listings/units/:unitType/:unitId/recommendations` | Host, Admin | Replace unit recommendations. |

### Listing units

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/listings/:id/stays` | Public | List stay units. |
| POST | `/listings/:id/stays` | Host, Admin | Add a stay unit. |
| PATCH | `/listings/:id/stays/:stayId` | Host, Admin | Update a stay unit. |
| DELETE | `/listings/:id/stays/:stayId` | Host, Admin | Remove a stay unit. |
| GET | `/listings/:id/experiences` | Public | List experience units. |
| POST | `/listings/:id/experiences` | Host, Admin | Add an experience unit. |
| PATCH | `/listings/:id/experiences/:experienceId` | Host, Admin | Update an experience unit. |
| DELETE | `/listings/:id/experiences/:experienceId` | Host, Admin | Remove an experience unit. |
| GET | `/listings/:id/transport` | Public | List transport routes. |
| POST | `/listings/:id/transport` | Host, Admin | Add a transport route. |
| PATCH | `/listings/:id/transport/:transportId` | Host, Admin | Update a transport route. |
| DELETE | `/listings/:id/transport/:transportId` | Host, Admin | Remove a transport route. |

### Listing media, amenities, rules and policies

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/listings/:id/images` | Host, Admin | Upload images. |
| DELETE | `/listings/:id/images` | Host, Admin | Remove an image. |
| POST | `/listings/:id/amenities` | Host, Admin | Add an amenity. |
| DELETE | `/listings/:id/amenities/:amenityId` | Host, Admin | Remove an amenity. |
| POST | `/listings/:id/rules` | Host, Admin | Add a rule. |
| DELETE | `/listings/:id/rules/:ruleId` | Host, Admin | Remove a rule. |
| GET | `/listings/:id/policies` | Public | Property policies. |
| PUT | `/listings/:id/policies` | Host, Admin | Replace property policies. |
| GET | `/listings/:id/stays/:stayId/policies` | Public | Stay policies. |
| POST | `/listings/:id/stays/:stayId/policies` | Host, Admin | Add a stay policy. |
| PUT | `/listings/:id/stays/:stayId/policies` | Host, Admin | Replace stay policies. |
| GET | `/listings/:id/experiences/:experienceId/policies` | Public | Experience policies. |
| POST | `/listings/:id/experiences/:experienceId/policies` | Host, Admin | Add an experience policy. |
| PUT | `/listings/:id/experiences/:experienceId/policies` | Host, Admin | Replace experience policies. |
| GET | `/listings/:id/transport/:transportId/policies` | Public | Transport policies. |
| POST | `/listings/:id/transport/:transportId/policies` | Host, Admin | Add a transport policy. |
| PUT | `/listings/:id/transport/:transportId/policies` | Host, Admin | Replace transport policies. |
| PATCH | `/listings/policies/:policyId` | Host, Admin | Update one policy. |
| DELETE | `/listings/policies/:policyId` | Host, Admin | Delete one policy. |

## Search

Search routes are public and answer on `/api/...` and `/api/v1/...`. `q` is required on every route. Each route takes only the fields of its own category. The global validation pipe removes other fields. Text matches title and description (tsvector full text and pg_trgm fuzzy match), city and transport route names.

In local development, the rate limiter and the request origin check are off. They run only when `NODE_ENV=production`.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/search/stays` | Public | Search active stays. Filters: `city`, `partnerId`, `guests`, `minPrice`, `maxPrice`, `dates` or `date`, `roomType`, `roomTypeIds`. |
| GET | `/search/escapes` | Public | Search active escapes. Filters: `city`, `partnerId`, `guests`, `minPrice`, `maxPrice`, `dates` or `date`. |
| GET | `/search/transport` | Public | Search active transport. Filters: `origin`, `destination`, `transportType`, `vehicleType`, `guests` (minimum seats), `minPrice`, `maxPrice`, `dates` or `date`. |
| GET | `/search/packages` | Public | Search published packages. Filters: `city`, `partnerId`, `guests`, `minPrice`, `maxPrice`, `dates` or `date`. |

## Bookings

`:id` accepts the booking id or the booking reference. `GET /bookings/:id` also finds a package booking by its id or reference.

### Guest bookings

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/bookings` | Public | Create a booking for a listing. A guest without an account can book. |
| GET | `/bookings` | Guest | List own bookings, including package bookings. |
| GET | `/bookings/grouped` | Guest | Own bookings grouped by state. |
| GET | `/bookings/:id` | Guest, Host, Admin | Booking detail. |
| GET | `/bookings/:id/receipt` | Guest, Host, Admin | Paid booking receipt data. |
| PATCH | `/bookings/:id` | Public | Change guest details on an open 10-minute hold. Send `expectedUpdatedAt` to stop a stale write. |
| POST | `/bookings/:id/cancel` | Guest, Host, Admin | Cancel, refund and reopen inventory. |
| POST | `/bookings/:id/release` | Guest | Release a pending hold. |

### Host bookings

Host routes use a host token.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/host/bookings` | Host | List bookings on own listings. |
| GET | `/host/bookings/all` | Host | Read every booking in the table, listings and packages. |
| GET | `/host/bookings/:id` | Host | One booking on own listings. Also finds package bookings that include a booking on own listings. |
| GET | `/host/bookings/:id/receipt` | Host | Paid booking receipt data. |
| PATCH | `/host/bookings/:id` | Host | Edit a booking on own listings. Fields: `customerName`, `customerPhone`, `customerEmail`, `specialRequests`, `amount`, `refundAmount`. Package bookings take name, phone, email and amount. |
| PATCH | `/host/bookings/:id/status` | Host | Confirm a pending booking. |
| POST | `/host/bookings/:id/cancel` | Host | Cancel a booking. |
| POST | `/host/bookings/:id/check-in` | Host | Complete check-in. |
| POST | `/host/bookings/:id/check-out` | Host | Complete check-out and reopen inventory. |

### Admin bookings

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/admin/bookings` | Admin | List every booking. |
| GET | `/admin/bookings/deleted` | Admin | List soft-deleted bookings. |
| GET | `/admin/bookings/:id` | Admin | Booking detail. |
| GET | `/admin/bookings/:id/receipt` | Admin | Paid booking receipt data. |
| PATCH | `/admin/bookings/:id` | Admin | Edit any booking. Same fields as the host patch. |
| POST | `/admin/bookings/:id/cancel` | Admin | Cancel a booking. |
| POST | `/admin/bookings/:id/check-in` | Admin | Complete check-in. |
| POST | `/admin/bookings/:id/check-out` | Admin | Complete check-out and reopen inventory. |
| POST | `/admin/bookings/:id/rebook` | Admin | Rebook a failed booking on a late payment. |
| DELETE | `/admin/bookings/:id` | Admin | Soft-delete a booking. |

## Packages

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/packages` | Public | List published packages. |
| GET | `/packages/:idOrSlug` | Public | Package detail. |
| POST | `/packages/:idOrSlug/book` | Public | Book the full package. |
| GET | `/packages/bookings/:bookingRef` | Guest, Host, Admin | Package booking detail. |
| POST | `/packages/bookings/:bookingRef/release` | Guest | Release a package hold. |
| POST | `/packages` | Admin | Create a package. |
| PATCH | `/packages/:id` | Admin | Edit a draft package. |
| POST | `/packages/:id/publish` | Admin | Publish a package. |
| POST | `/packages/:id/unpublish` | Admin | Unpublish a package. |
| DELETE | `/packages/:id` | Admin | Archive a package. |

## Payments

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/payments` | Guest | Pay an existing booking: `{ bookingId | bookingRef, provider, paymentMethod?, phone? }`. Provider: `dpo`, `airtel`, `mtn` or `eskrow`. |
| POST | `/payments/initiate` | Guest | Older full-body start route. Same providers. |
| POST | `/payments/dpo/initiate` | Guest | Create the DPO payment token. |
| POST | `/payments/dpo/verify` | Guest | Verify a payment token. |
| POST | `/payments/dpo/webhook` | Public | DPO server callback. |
| POST | `/payments/airtel/callback` | Public | Airtel Money result callback. |
| POST | `/payments/mtn/callback` | Public | MTN MoMo result callback. |
| POST | `/payments/eskrow/callback` | Public | Eskrow result callback. |
| GET | `/payments/late` | Admin | List late, unattached successful payments for review. |
| POST | `/payments/:id/rebook` | Admin | Rebook the failed booking on a late payment. The server checks and takes inventory, patches the booking and payment, writes guest and host notifications and writes the paid outbox row. |
| POST | `/payments/:id/refund` | Admin | Refund a late payment instead of rebooking it. Optional body: `{ reason? }`. |

## Reviews

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/reviews/property/:propertyId` | Public | Reviews for a listing. |
| POST | `/reviews` | Guest | Write a review after a completed stay. |
| GET | `/reviews/user` | Guest | Own reviews. |

## Notifications

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/notifications` | Guest | Paginated notifications. |
| GET | `/notifications/unread-count` | Guest | Unread badge count. |
| PATCH | `/notifications/:id/read` | Guest | Mark one as read. |
| POST | `/notifications/read-all` | Guest | Mark all as read. |
| DELETE | `/notifications/:id` | Guest | Dismiss one. |

## Saved

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/saved` | Guest | Paginated saved listings. |
| POST | `/saved/toggle` | Guest | Save or unsave a listing. |
| DELETE | `/saved/:listingId` | Guest | Remove a saved listing. |

## Uploads

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/uploads/avatar` | Guest | Upload an avatar. |
| POST | `/uploads/listing/:listingId/images` | Host | Validate images, upload them to S3, then save their URLs on the listing. |
| DELETE | `/uploads/listing/:listingId/images` | Host | Remove an image URL from the listing and delete the S3 file. |
| POST | `/uploads/stay/:stayId/images` | Host | Upload stay images to S3, then save them on the listing. |
| DELETE | `/uploads/stay/:stayId/images` | Host | Delete stay images. |
| POST | `/uploads/escape/:escapeId/images` | Host | Upload escape images to S3, then save them on the listing. |
| DELETE | `/uploads/escape/:escapeId/images` | Host | Delete escape images. |
| POST | `/uploads/transport/:transportId/images` | Host | Upload transport images to S3, then save them on the listing. |
| DELETE | `/uploads/transport/:transportId/images` | Host | Delete transport images. |
| DELETE | `/uploads/:key` | Guest | Delete an uploaded file. |

## Other

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/home` | Public | Guest home data. |
| GET | `/admin` | Admin | Admin home data. |
| GET | `/partner` | Host | Partner home data. |
| POST | `/disputes` | Guest | Open a dispute. |
| GET | `/disputes/my` | Guest | Own disputes. |
| POST | `/host-applications` | Guest | Apply to become a host. |
| GET | `/host-applications/me` | Guest | Own application. |
| GET | `/host-applications` | Admin | List applications. |
| GET | `/host-applications/:id` | Guest, Admin | One application. |
| PATCH | `/host-applications/:id` | Guest | Update an application. |
| DELETE | `/host-applications/:id` | Guest | Withdraw an application. |
| GET | `/host-applications/:id/documents/:index` | Admin | Download a document. |
| PATCH | `/host-applications/:id/review` | Admin | Review an application. |
| GET | `/policies` | Public | List policies. |
| GET | `/policies/:slug` | Public | One policy. |

## Removed aliases

| Old route | Canonical route |
| --- | --- |
| `/properties/*` | `/listings/*` |
| `POST /listings/unified` | `POST /listings` |
| `GET /bookings/my-trips` | `GET /bookings/grouped` |
| `GET /users/me` | `GET /users/profile` |
| `PATCH /notifications/read-all` | `POST /notifications/read-all` |
| `GET /payments/dpo/verify/:token` | `POST /payments/dpo/verify` |
| `GET /reviews/listing/:id` | `GET /reviews/property/:id` |
| `/wishlist/*` | `/saved/*` |
| `POST /auth/host/login` | `POST /auth/host/login` |
| `POST /auth/admin/login` | `POST /auth/admin/login` |
| `POST /bookings/:id/confirm-check-in` | `POST /bookings/:id/check-in` |
