# Nearby Escapes Server

Backend API for Nearby Escapes, a travel booking platform for stays, experiences, and transport in Zambia. Hosts publish bookable inventory; guests discover listings, reserve inventory, pay, and manage their trips.

## How the API is organized

The API is organized around actions and resources. Users call the same resource endpoints; each action applies authentication, role, ownership, and booking-state checks as needed. A role does not get a separate copy of the API. For example, guests and hosts can both read a booking they are party to, while only its host can check a guest in and only its guest can confirm check-in.

The four account roles in the database are:

| Role | Typical actions |
|---|---|
| `GUEST` | Browse listings, save listings, book, pay, manage own trips, review completed stays, raise disputes |
| `HOST` | Guest actions plus manage own properties and inventory, handle bookings for own listings, check guests in/out |
| `ADMIN` | Platform administration and support actions, subject to the action's authorization checks |
| `SUPER_ADMIN` | Elevated administrative access |

Role checks alone are not sufficient for user-owned records. The API must also verify that the authenticated user owns the profile, listing, booking, notification, or other record being changed. Administrative exceptions should be explicit and limited to actions that need them.

## Domain model

- A `Property` is a host's business or brand, with shared location, photos, amenities, and rules.
- A property contains bookable inventory: `Stay` units (rooms, chalets), `Experience` activities with time slots, or `Transport` routes/services.
- Bookings reference the relevant inventory and capture guest, host, dates or slots, price, and booking state.
- Users can also manage saved listings, notifications, reviews, disputes, and account profiles.

## Main user actions and API areas

All routes are prefixed with `/api`. Swagger is available at `/api/docs` outside production.

| User action | API area | Access pattern |
|---|---|---|
| Register, verify email, sign in/out, recover account | `/auth` | Public actions and authenticated current-user actions |
| Read or edit own profile; view public profile | `/users` | Own-profile changes use the authenticated user; public profile reads are limited to public fields |
| Discover, view, and filter properties/listings | `/properties`, `/listings` | Public reads |
| Create, edit, publish, or remove a property and its inventory | `/properties`, `/listings` | Authenticated host actions with ownership checks; property photos upload through `POST /properties/:id/images` |
| Create bookings, view trips, cancel, check in/out | `/bookings` | Guest/host must be a party to the booking; each state-changing action checks role, ownership, and booking state |
| Initiate and verify payment | `/payments` | Authenticated booking guest, with payment provider callback/webhook actions |
| Manage saved listings | `/wishlist`, `/saved` | Authenticated user's own saved items |
| Read or manage notifications | `/notifications` | Authenticated user's own notifications |
| Read policies; administer policy content | `/policies` | Published policy reads are public; writes are administrative |
| Submit and manage disputes | `/disputes` | Dispute parties submit/view their own cases; administrative resolution is restricted |
| Read or create reviews | `/reviews` | Reads are public; creation is authenticated and tied to an eligible booking |

Some areas currently have compatibility routes (for example `/properties` and `/listings`, or `/wishlist` and `/saved`). Treat them as API aliases until a deliberate consolidation removes them.

## Booking flow

Creating a booking places a temporary hold on its inventory while the guest completes payment. A successful payment confirms the booking; an expired or released hold frees the inventory. Hosts and guests perform their respective booking actions through the same `/bookings` resource, with authorization based on the authenticated account and booking relationship. Check-in confirmation and payout processing are implemented in the booking and payment services; consult those services for current state transitions and payout behavior.

## Technology

| Area | Technology |
|---|---|
| API framework | NestJS 11, TypeScript |
| Data store and ORM | PostgreSQL, Prisma 7 |
| Authentication | JWT, Passport |
| Payments | DPO Group |
| File storage | S3-compatible storage via AWS SDK |
| API documentation | Swagger / OpenAPI |

## Local development

Requirements: Node.js 20+, PostgreSQL, and credentials/configuration for the services used by the features you run.

```bash
npm install
npm run start:dev
```

Configure environment variables in `.env`; see `.env.example`. The API listens on port `3000` by default. Docker Compose starts the API and PostgreSQL database.

Useful commands:

```bash
npm run build
npm run test
npm run test:e2e
```

The database schema is in `prisma/schema.prisma`; Prisma connection settings are in `prisma.config.ts`.

## License

Proprietary software for Nearby Escapes Travel Agency. All rights reserved.
