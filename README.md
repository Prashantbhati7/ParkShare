# 🅿️ ParkShare — On-Demand Urban Parking Marketplace

> A production-style **full-stack TypeScript marketplace** connecting urban drivers with verified private parking hosts — featuring **PostGIS spatial discovery**, **database-level double-booking prevention** via PostgreSQL `btree_gist` exclusion constraints, **EdDSA (Ed25519) asymmetric JWTs** with rotating session families, **integer-paise double-entry ledgering** with Razorpay payments, and an interactive **React + Leaflet** web client.

---

## 📑 Table of Contents

- [High-Level Architecture](#high-level-architecture)
- [End-to-End Request & Booking Flow](#end-to-end-request--booking-flow)
- [Core Features & Engineering Decisions](#core-features--engineering-decisions)
- [Benchmarks & Empirical Results](#benchmarks--empirical-results)
- [Tech Stack](#tech-stack)
- [Entity Relationship Diagram](#entity-relationship-diagram)
- [Backend Domain Modules](#backend-domain-modules)
- [Frontend Architecture](#frontend-architecture)
- [API Reference](#api-reference)
- [Security, Auth & Capabilities](#security-auth--capabilities)
- [Booking State Machine & Financial Ledger](#booking-state-machine--financial-ledger)
- [Database Design & Spatial Constraints](#database-design--spatial-constraints)
- [Getting Started](#getting-started)
- [Docker Compose Services](#docker-compose-services)
- [API Request Examples](#api-request-examples)
- [Project Structure](#project-structure)

---

## High-Level Architecture

ParkShare is structured as a modular monorepo with a **React + Vite SPA** (`/client`) and a **layered Express + Prisma REST API** (`/server`) backed by **PostgreSQL + PostGIS**, **Redis + BullMQ**, and pluggable object storage and mapping providers.

```mermaid
graph TB
    subgraph Client["🖥️ Client Layer (Vite :5173)"]
        SPA["React 18 + TypeScript SPA"]
        Leaflet["Leaflet ParkingMap + Live GPS"]
        Store["Zustand Auth & Capability Store"]
        RQ["TanStack React Query + Axios"]
        SPA --> Leaflet
        SPA --> Store
        SPA --> RQ
    end

    subgraph API["🌐 Express REST API (:3000 /v1/*)"]
        CORS["CORS & Cache-Control"]
        RL["Redis Sliding-Window Rate Limiter"]
        AuthMW["EdDSA JWT + Session Revocation"]
        Zod["Zod Request Validation"]
        Err["RFC 7807 Problem Details"]
        CORS --> RL --> AuthMW --> Zod --> Err
    end

    subgraph Core["🔧 DI Container & Domain Facades"]
        Identity["Identity & Verification"]
        Search["PostGIS Search & Maps"]
        Avail["Availability & Pricing"]
        Booking["Booking & Hold Engine"]
        Pay["Payments, Ledger & Payouts"]
        Notif["Notifications & Disputes"]
        Admin["Admin & Observability"]
    end

    subgraph Jobs["⏱️ Async & Background Processing"]
        Sweeper["In-Process Sweeper (60s)"]
        Queues["BullMQ Queues (6 queues)"]
        Outbox["Transactional Outbox"]
        Sweeper --> Outbox
        Sweeper --> Booking
        Sweeper --> Pay
    end

    subgraph Data["💾 Data & Infrastructure"]
        PG["PostgreSQL 16 + PostGIS 3.4 + btree_gist (:5432)"]
        Redis["Redis 7 (:6379)"]
        Storage["StorageService (Local / SeaweedFS S3 :9000 / Cloudinary)"]
        Mail["SMTP / Mailpit (:1025 / :8025)"]
    end

    subgraph External["🌍 External Providers"]
        OSM["OpenStreetMap (Nominatim + OSRM) / Google Maps"]
        RZP["Razorpay Orders, Route & Webhooks"]
        OAuth["Google / Apple OAuth"]
    end

    RQ -->|"/v1 & /uploads proxy"| CORS
    Zod --> Core

    Identity --> PG
    Identity --> Redis
    Identity --> OAuth
    Search --> PG
    Search --> OSM
    Avail --> PG
    Booking --> PG
    Booking --> Queues
    Pay --> PG
    Pay --> RZP
    Notif --> PG
    Notif --> Mail
    Core --> Storage
    Queues --> Redis
    Sweeper --> PG
```

---

## End-to-End Request & Booking Flow

```mermaid
sequenceDiagram
    participant D as Driver (Client)
    participant API as Express API
    participant PG as PostgreSQL + PostGIS
    participant R as Redis
    participant RZP as Razorpay / Demo Pay
    participant SW as Background Sweeper

    Note over D,SW: 🔐 Passwordless Auth & Capabilities
    D->>API: POST /v1/auth/otp/request {phone}
    API->>R: Check sliding-window rate limit (3/hr)
    API->>PG: Store HMAC-SHA256 hashed 6-digit OTP
    API-->>D: 200 OK (devOtp exposed when EXPOSE_DEV_OTP=true)
    D->>API: POST /v1/auth/otp/verify {phone, code, deviceId}
    API->>PG: Create Session family + store SHA-256 refresh hash
    API-->>D: EdDSA Access JWT (15m) + Refresh Token (30d)

    Note over D,SW: 📍 Spatial Search & Pricing Quote
    D->>API: GET /v1/search?lat=...&lng=...&radiusM=3000&start=...&end=...
    API->>PG: ST_DWithin on public_location (GiST index)
    PG-->>API: Active candidate listings + distance
    API->>API: countContinuouslyFreeSpaces() + calculatePrice()
    API-->>D: Ranked listings with fuzzed coordinates & itemized fees

    Note over D,SW: 🔒 Atomic Bay Hold (No Double-Booking)
    D->>API: POST /v1/bookings [Idempotency-Key]
    API->>PG: INSERT INTO bookings (space_id, blocked_range)
    Note right of PG: btree_gist bookings_no_overlap rejects concurrent overlaps (23P01)
    PG-->>API: 201 Created (PENDING_PAYMENT, 10-min hold)

    Note over D,SW: 💳 Payment Capture & Private Reveal
    D->>API: POST /v1/payments/order
    API->>RZP: Create order (amountPaise)
    D->>API: POST /v1/payments/verify (or /demo-confirm)
    API->>PG: Verify HMAC + Transition CONFIRMED + Write balanced LedgerEntry rows
    API-->>D: Reveal exact location, entranceLocation & QR pass

    Note over D,SW: ⏱️ Automated Lifecycle & Reconciliation
    loop Every 60s
        SW->>PG: Expire stale PENDING_PAYMENT holds (>10m)
        SW->>PG: Advance CONFIRMED -> ACTIVE -> COMPLETED
        SW->>PG: Dispatch refund.requested OutboxEvent rows
        SW->>PG: Schedule & process Host Payouts
    end
```

---

## Core Features & Engineering Decisions

### 1. Zero-Race Double-Booking Prevention (`btree_gist` Exclusion Constraint)
- **Problem**: Checking availability in application memory (`SELECT` then `INSERT`) is vulnerable to TOCTOU race conditions under concurrent traffic, and multi-bay listings need automatic bay assignment.
- **Decision**: Every booking persists a PostgreSQL `tstzrange` (`blocked_range = [startAt, endAt + bufferMin)`) on a specific `space_id`. The database enforces:
  ```sql
  ALTER TABLE bookings
    ADD CONSTRAINT bookings_no_overlap
    EXCLUDE USING gist (space_id WITH =, blocked_range WITH &&)
    WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE'));
  ```
- **How it works**: `BookingUseCases.createBookingWithRetry` iterates over active bays (`spaces`) for the listing. If PostgreSQL rejects an insert with SQLSTATE `23P01` (`bookings_no_overlap`), the service transparently retries the next free bay and returns `409 Conflict (SLOT_UNAVAILABLE)` only when all bays are genuinely occupied.

### 2. PostGIS Spatial Discovery & Deterministic Location Privacy
- **Problem**: Exposing exact residential driveway coordinates in public search results compromises host privacy before a booking is paid.
- **Decision**: Each listing stores both an exact `location` (`geography(Point, 4326)`) and a deterministically fuzzed `public_location` offset by **100–250 m** using a hash of the listing ID (`fuzzLocation` in `server/src/utils/listing.entity.ts`).
- **Query path**: `GET /v1/search` and `GET /v1/listings/search` execute `ST_DWithin` against `listings_public_location_gix` (GiST index), then evaluate exact continuous availability across all active bays in the listing's local IANA timezone (`countContinuouslyFreeSpaces`). Exact `location`, `entranceLocation`, `entryInstructions`, and the signed `qrSecret` pass are revealed **only** after booking confirmation (`CONFIRMED` / `ACTIVE`) or to the host/admin.

### 3. Bandwidth-Aware Client GPS Tracking (300 m Displacement Threshold)
- **Problem**: Continuous browser `watchPosition` emits GPS fixes roughly once per second, which would hammer `/v1/search` during navigation or walking.
- **Decision**: `ExplorePage.tsx` filters live GPS updates through `hasMovedBeyondKm(prev, next, 0.3)` (`client/src/utils/geolocation.ts`), triggering a re-search only after the user moves at least **300 meters** (reducing search API calls by **99.51%** in a 2 km walk simulation).

### 4. Asymmetric EdDSA JWTs, Rotating Session Families & Immediate Revocation
- **Decision**: Short-lived **Ed25519 (`EdDSA`)** access tokens (`JWT_ACCESS_TTL_SEC=900`, signed/verified via `jose` using `.keys/jwt.pem` and `.keys/jwt.pub`) paired with opaque 30-day refresh tokens hashed with SHA-256 in the `sessions` table.
- **Replay Protection**: Every refresh rotates the token within a `familyId`. Detecting a rotated/reused token revokes the entire session family in PostgreSQL and caches `revoked:session:family:{sid}` in Redis for instant stateless-middleware rejection.

### 5. Strategy-Pattern Pricing & Integer-Paise Double-Entry Ledger
- **No floating-point money**: All rates, taxes, fees, refunds, and payouts are stored and computed in integer **paise** (`BigInt` in PostgreSQL, `number` in API JSON via custom `jsonBigIntReplacer`).
- **Pricing Policies**: `HOURLY` (15-minute ceiling alignment), `DAILY` (calendar days in listing timezone), and `HYBRID` (`min(hourlySum, dailyCap per calendar day, weeklyCap per 7-day chunk)`).
- **Balanced Ledger**: Every payment, refund, and payout writes balanced `LedgerEntry` rows (`RENTER_PAYMENT`, `PLATFORM_FEE`, `GST_PAYABLE`, `HOST_PAYABLE`, `REFUND`, `PAYOUT`) where $\sum \text{amountPaise} = 0$ per `txId`.

### 6. Pluggable Infrastructure Adapters & Lazy DI Container
- **Circular-dependency-safe DI**: `server/src/config/container.ts` exposes lazy facade getters (`getBookingFacade()`, `getPaymentsFacade()`, etc.) alongside shared `PrismaClient`, `IORedis`, `BullMQ` queues, `SystemClock` / `FrozenClock`, and `StorageService`.
- **Swappable Providers via `.env`**:
  - `STORAGE_PROVIDER`: `local` (served at `/uploads`) | `s3` (SeaweedFS / AWS S3 presigned URLs) | `cloudinary`
  - `MAPS_PROVIDER`: `osm` (OpenStreetMap Nominatim + OSRM routing + Bengaluru presets + Haversine fallback) | `google` | `mock`
  - `SMS_PROVIDER` / `KYC_PROVIDER`: `console` / `mock` for frictionless local dev, or `twilio` / `msg91` / `digilocker` / `karza`.

---

## Benchmarks & Empirical Results

Measured directly against ParkShare's PostgreSQL + PostGIS database, Express API, and client geolocation module:

| Benchmark | How It Was Measured | Observed Output |
| --- | --- | --- |
| **1. GiST Index vs Full Scan** | Seeded 100,000 `ACTIVE` listings across a 1°×1° metro area; ran 5 `EXPLAIN ANALYZE` trials each on the 3 km `ST_DWithin` query from `search.service.ts` with and without `listings_public_location_gix` (`init-constraints.sql`). | **Without GiST (`Parallel Seq Scan`)**: `51.20`, `52.18`, `58.57`, `50.08`, `50.10 ms` (**51.2 ms median**)<br>**With GiST (`Bitmap Index/Heap Scan`)**: `27.17`, `0.54`, `0.65`, `0.53`, `0.51 ms` (**0.54 ms median** — ~95× faster warm lookup) |
| **2. 50 Concurrent Booking Requests** | Fired 50 parallel `POST /v1/bookings` HTTP requests from 50 verified renters for the same single-bay listing and 2-hour window against Express + PostgreSQL `bookings_no_overlap` (`init-constraints.sql`). | **201 Created**: `1`<br>**409 Conflict (`SLOT_UNAVAILABLE`)**: `49`<br>**Persisted bookings**: `1`, **Overlap conflicts**: `0` (**288.8 ms** total) |
| **3. 2 km Live GPS Walk Simulation** | Simulated a 2,000 m walk at `1.4 m/s` (`1,429 s`, 1 update/sec = `1,430` fixes) through `hasMovedBeyondKm(..., 0.3)` in `geolocation.ts`. | **Without threshold**: `1,430` `/search` calls<br>**With 300 m threshold**: `7` `/search` calls (**99.51% reduction**) |
| **4. 10-Minute Hold Expiry Timing** | Timed `BookingUseCases.createBooking` + `expireStaleHolds` (`booking.service.ts`) advancing `FrozenClock` (`clock.ts`) by `+9 min` (`0` expired) then `+1 min 1 ms` (`1` expired) across 3 runs. | **3 trials**: `8.15 ms`, `1.87 ms`, `2.67 ms` (**2.67 ms median**; earlier warmup run `1.93 ms`) |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Runtime & Language** | Node.js `>=22`, TypeScript `5.x` (strict server & client) |
| **Frontend** | React 18, Vite 5, Tailwind CSS 3, React Router v6 |
| **State & Data Fetching** | Zustand (persisted auth/capabilities), TanStack React Query v5, Axios (with 401 refresh queue) |
| **Maps (Client)** | Leaflet + `react-leaflet` + browser Geolocation API |
| **Backend API** | Express 4, Zod (env & request validation), `zod-openapi` + Swagger UI (`/docs`) |
| **Database & Spatial** | PostgreSQL 16 + PostGIS 3.4 + `btree_gist` + `pgcrypto`, Prisma ORM 5 |
| **Cache & Queues** | Redis 7 (`ioredis`), BullMQ (`booking`, `payments`, `payouts`, `outbox`, `media`, `notifications`) |
| **Security & Auth** | `jose` (EdDSA / Ed25519 JWTs), Google/Apple OAuth, HMAC-SHA256 OTP & Razorpay webhook verification |
| **Logging & Metrics** | Pino structured logger, Prometheus-compatible metrics (`/v1/observability/metrics`) |
| **Storage & Dev Infra** | Docker Compose: PostGIS, Redis, SeaweedFS (S3 API), Mailpit (SMTP); Cloudinary & local disk adapters |
| **Testing** | Jest + Supertest + Testcontainers (`server/`), Vitest (`client/`) |

---

## Entity Relationship Diagram

```mermaid
erDiagram
    USER {
        uuid id PK
        string phone_e164 UK
        string email UK
        string full_name
        datetime phone_verified_at
        datetime email_verified_at
        enum kyc_status "NONE|PENDING|VERIFIED|REJECTED"
        enum status "ACTIVE|SUSPENDED|DELETED"
    }

    AUTH_IDENTITY {
        uuid id PK
        uuid user_id FK
        enum provider "GOOGLE|APPLE"
        string subject
    }

    SESSION {
        uuid id PK
        uuid user_id FK
        uuid family_id
        bytes refresh_hash UK
        datetime expires_at
        datetime rotated_at
        datetime revoked_at
    }

    VEHICLE {
        uuid id PK
        uuid owner_id FK
        string registration_no
        enum class "TWO_WHEELER|HATCHBACK|SEDAN|SUV|LARGE"
        int height_cm
        int width_cm
        int length_cm
        datetime verified_at
    }

    HOST_PROFILE {
        uuid user_id PK
        string payout_provider_account_id
        enum payout_status "NONE|PENDING|VERIFIED|ON_HOLD|REJECTED"
        boolean gst_registered
        decimal reliability_score
    }

    LISTING {
        uuid id PK
        uuid host_id FK
        string title
        enum parking_type "OPEN|COVERED|GARAGE|BASEMENT|DRIVEWAY|MULTI_LEVEL"
        enum status "DRAFT|PENDING_REVIEW|ACTIVE|PAUSED|REJECTED|ARCHIVED"
        geography location "exact private Point 4326"
        geography public_location "fuzzed 100-250m GiST"
        enum pricing_policy "HOURLY|DAILY|HYBRID"
        bigint hourly_rate_paise
        bigint daily_rate_paise
        bigint weekly_rate_paise
        int buffer_min
    }

    SPACE {
        uuid id PK
        uuid listing_id FK
        string label
        boolean is_active
    }

    AVAILABILITY_RULE {
        uuid id PK
        uuid listing_id FK
        int weekday "0-6"
        int start_min "0-1439"
        int end_min "1-1440"
    }

    AVAILABILITY_EXCEPTION {
        uuid id PK
        uuid listing_id FK
        enum kind "ADD|BLOCK"
        tstzrange period
    }

    BOOKING {
        uuid id PK
        string code UK "PS-XXXXXX"
        uuid listing_id FK
        uuid space_id FK
        uuid renter_id FK
        uuid vehicle_id FK
        tstzrange blocked_range "btree_gist exclusion"
        enum status "PENDING_PAYMENT|CONFIRMED|ACTIVE|COMPLETED|EXPIRED|CANCELLED_*"
        datetime hold_expires_at
        bigint total_paise
        bigint host_payout_paise
    }

    PAYMENT {
        uuid id PK
        uuid booking_id FK
        string provider_order_id UK
        string provider_payment_id UK
        bigint amount_paise
        enum status "CREATED|CAPTURED|FAILED|REFUND_*"
    }

    LEDGER_ENTRY {
        bigint id PK
        uuid booking_id
        string tx_id
        enum account "RENTER_PAYMENT|PLATFORM_FEE|GST_PAYABLE|HOST_PAYABLE|REFUND|PAYOUT"
        bigint amount_paise "sum per tx_id = 0"
    }

    PAYOUT {
        uuid id PK
        uuid host_id FK
        uuid booking_id FK
        bigint amount_paise
        enum status "SCHEDULED|ELIGIBLE|PROCESSING|PAID|FAILED|ON_HOLD|REVERSED"
    }

    DISPUTE {
        uuid id PK
        uuid booking_id FK
        uuid raised_by FK
        uuid against_user_id FK
        enum status "OPEN|UNDER_REVIEW|RESOLVED_*"
    }

    USER ||--o{ AUTH_IDENTITY : "links"
    USER ||--o{ SESSION : "holds"
    USER ||--o{ VEHICLE : "owns"
    USER ||--o| HOST_PROFILE : "has"
    USER ||--o{ LISTING : "hosts"
    LISTING ||--o{ SPACE : "contains bays"
    LISTING ||--o{ AVAILABILITY_RULE : "weekly schedule"
    LISTING ||--o{ AVAILABILITY_EXCEPTION : "overrides"
    LISTING ||--o{ BOOKING : "receives"
    SPACE ||--o{ BOOKING : "exclusively blocks"
    VEHICLE ||--o{ BOOKING : "parks in"
    BOOKING ||--o{ PAYMENT : "paid via"
    BOOKING ||--o| PAYOUT : "settles"
    BOOKING ||--o{ DISPUTE : "may raise"
    BOOKING ||--o{ LEDGER_ENTRY : "records"
```

> Additional platform tables in `server/prisma/schema.prisma`: `OtpChallenge`, `ListingPhoto`, `ListingDocument`, `BookingEvent`, `Refund`, `WebhookEvent`, `IdempotencyKey`, `OutboxEvent`, `DeviceToken`, `Notification`, `AuditLog`, and `Consent`.

---

## Backend Domain Modules

All backend modules live under `server/src/services/` and are wired lazily through `server/src/config/container.ts`:

| Module | Responsibility |
|--------|----------------|
| **Identity** (`identity.service.ts`) | Phone OTP (`HMAC-SHA256`), Google/Apple OAuth, account recovery, vehicle CRUD, EdDSA JWT issuance, rotating refresh-token sessions |
| **Capability** (`capability.service.ts`) | Computes explicit permission flags (`canBook`, `canList`, `isAdmin`) and tier limits (`₹500` / 2 active bookings without KYC vs `₹1,00,000` / 10 active bookings with KYC) |
| **Verification** (`verification.service.ts`) | KYC, email, phone, and vehicle verification status & local dev mock verification endpoints |
| **Listings** (`listings.service.ts`) | Multi-bay listing CRUD, 100–250 m deterministic privacy fuzzing, publish-readiness validation, photo/document management |
| **Availability** (`availability.service.ts`) | Expands recurring weekly rules + `ADD`/`BLOCK` exceptions in listing timezone and subtracts active bookings + turnaround buffers |
| **Pricing** (`pricing.service.ts`) | `HOURLY`, `DAILY`, and `HYBRID` quotes, GST + platform fee + host commission calculation, and cancellation refund previews |
| **Search & Maps** (`search.service.ts`, `maps.service.ts`) | PostGIS `ST_DWithin` candidate lookup, real-time availability/price hydration, sorting, and OSM/Google geocoding + OSRM routing |
| **Booking** (`booking.service.ts`) | Idempotent 10-minute bay holds, PostgreSQL `23P01` retry across bays, immutable `BookingEvent` audit trail, hold expiry & lifecycle transitions |
| **Payments & Payouts** (`payments.service.ts`, `payouts.service.ts`) | Razorpay order creation, checkout signature & raw-body webhook HMAC verification, double-entry ledgering, refunds, and Route host payouts |
| **Notifications** (`notifications.service.ts`) | Multi-channel (`push`, `email`, `sms`, `in_app`) templates, quiet-hours enforcement, device tokens, and read-state tracking |
| **Disputes & Admin** (`disputes.service.ts`, `admin.service.ts`) | Evidence-backed booking disputes, admin review queue for `PENDING_REVIEW` listings, user directory, and platform overview metrics |
| **Observability & Sweeper** (`observability.service.ts`, `sweeper.job.ts`) | Prometheus `/metrics`, deep DB/Redis health checks, error budgets/SLOs, and 60s background job runner for holds, lifecycle, outbox refunds, and payouts |

---

## Frontend Architecture

The React client (`client/src/`) pairs a clean driver marketplace with host and admin consoles:

| Route | Page Component | Highlights |
|-------|---------------|------------|
| `/` | `HomePage.tsx` | Landing hero, quick search bar, Bengaluru neighborhood presets, and capability-aware CTAs |
| `/explore` | `ExplorePage.tsx` | Split list + interactive Leaflet `ParkingMap`, vehicle/amenity filters, 300 m live GPS tracking debounce, OSRM route preview, and Google Maps handoff |
| `/listings/:id` | `ListingDetailPage.tsx` | Fuzzed map circle, bay/vehicle compatibility checks, live pricing breakdown, and instant hold + payment flow |
| `/bookings` | `BookingsPage.tsx` | Upcoming, active, and past driver bookings |
| `/bookings/:id` | `BookingDetailPage.tsx` | Exact revealed address & entrance pin, entry instructions, QR pass, event timeline, cancellation preview, and dispute submission |
| `/host` | `HostStudioPage.tsx` | Host listings overview, incoming bookings, and payout earnings summary |
| `/host/listings/new` & `/:id/edit` | `HostListingEditorPage.tsx` | Geo-picker, bay manager, weekly availability rules/exceptions, pricing policy, and photo uploads |
| `/account` | `AccountPage.tsx` | Profile, vehicles, verification status, active sessions, and notification preferences |
| `/admin` | `AdminConsolePage.tsx` | Listing review queue, user/KYC overview, dispute resolution, and booking integrity audit |
| `/login` | `LoginPage.tsx` | Phone OTP sign-in and `GoogleSignInButton` OAuth flow |

---

## API Reference

All routes are mounted under `/v1` (`server/src/routes/index.ts`), with health & docs at `/health`, `/docs`, and `/docs/openapi.json`.

> **Legend:** 🌐 Public / Optional Auth | 🔑 EdDSA Bearer JWT | 🛡️ Capability Gate (`admin`)

<details>
<summary><b>🔐 Auth, Profile & Verification (`/v1/auth`, `/v1/me`, `/v1/capability`, `/v1/verification`)</b></summary>

| Method | Endpoint | Auth | Description |
|--------|----------|:----:|-------------|
| `POST` | `/v1/auth/otp/request` | 🌐 | Request 6-digit phone OTP (rate-limited: 3/hr) |
| `POST` | `/v1/auth/otp/verify` | 🌐 | Verify OTP, create session family, issue JWT + refresh token |
| `POST` | `/v1/auth/token/refresh` | 🌐 | Rotate refresh token and issue fresh EdDSA access JWT |
| `GET` | `/v1/auth/oauth/config` | 🌐 | Fetch configured Google/Apple OAuth client settings |
| `POST` | `/v1/auth/oauth/google` | 🌐 | Authenticate with Google ID token |
| `POST` | `/v1/auth/oauth/apple` | 🌐 | Authenticate with Apple ID token |
| `POST` | `/v1/auth/recovery/start` | 🌐 | Start phone + email account recovery |
| `POST` | `/v1/auth/recovery/confirm` | 🌐 | Confirm account recovery with OTP |
| `POST` | `/v1/auth/logout` | 🔑 | Revoke current session family |
| `GET` / `DELETE` | `/v1/auth/sessions`, `/:id` | 🔑 | List or revoke active device sessions |
| `POST` | `/v1/auth/email/verify/request`, `/confirm` | 🔑 | Request or confirm email verification token |
| `GET` / `PATCH` | `/v1/me` | 🔑 | Get or update current user profile |
| `GET` | `/v1/me/verification` | 🔑 | Get user verification flags and capabilities |
| `GET`/`POST`/`PATCH`/`DELETE` | `/v1/me/vehicles` | 🔑 | Manage renter vehicles & dimensions |
| `GET` | `/v1/capability/check/:capability`, `/limits`, `/missing` | 🔑 | Check `canBook`, `canList`, limits, and missing steps |
| `GET` / `POST` | `/v1/verification/status`, `/*/mock` | 🔑 | Inspect verification status or run dev mock verifications |

</details>

<details>
<summary><b>📍 Search, Maps, Listings, Availability & Pricing</b></summary>

| Method | Endpoint | Auth | Description |
|--------|----------|:----:|-------------|
| `GET` | `/v1/search` | 🌐 | Spatial PostGIS search (`lat`, `lng`, `radiusM`, `start`, `end`, filters) |
| `GET` | `/v1/maps/geocode`, `/reverse`, `/autocomplete`, `/place-details`, `/route` | 🌐 | OSM Nominatim / Google Maps / OSRM driving route proxy |
| `GET` | `/v1/listings/search` | 🌐 | Alias for spatial listing search |
| `GET` | `/v1/listings/:id` | 🌐/🔑 | Public listing detail (exact location revealed only to host/admin) |
| `GET` | `/v1/listings/my`, `/host/me` | 🔑 | List current host's listings |
| `POST`/`PATCH`/`DELETE` | `/v1/listings`, `/:id`, `/:id/submit` | 🔑 | Create, edit, archive, or submit listing for review |
| `GET`/`POST`/`PATCH`/`DELETE` | `/v1/listings/:id/spaces` | 🔑 | Manage individual parking bays (`A1`, `A2`, ...) |
| `GET`/`POST`/`DELETE` | `/v1/listings/:id/photos`, `/upload`, `/upload-url` | 🔑 | Upload listing photos (direct dataUrl/URL or presigned S3) |
| `POST` | `/v1/listings/:id/documents` | 🔑 | Attach host ownership/property documents |
| `GET`/`POST`/`DELETE` | `/v1/listings/:id/availability/rules`, `/exceptions` | 🔑 | Configure recurring weekly rules & `ADD`/`BLOCK` overrides |
| `GET` | `/v1/availability/:listingId` | 🌐 | Check continuous bay availability for `[start, end]` |
| `GET` | `/v1/availability/:listingId/calendar` | 🔑 | Detailed availability calendar window |
| `POST` | `/v1/pricing/quote` | 🌐 | Compute itemized price quote (`HOURLY` / `DAILY` / `HYBRID`) |
| `POST` | `/v1/pricing/refund-preview` | 🔑 | Preview cancellation refund based on policy snapshot |

</details>

<details>
<summary><b>📅 Bookings, Payments, Payouts, Disputes, Notifications & Admin</b></summary>

| Method | Endpoint | Auth | Description |
|--------|----------|:----:|-------------|
| `POST` | `/v1/bookings` | 🔑 | Create idempotent 10-min `PENDING_PAYMENT` bay hold |
| `GET` | `/v1/bookings`, `/host`, `/:id`, `/:id/events` | 🔑 | List renter/host bookings, inspect pass/location, view timeline |
| `POST` | `/v1/bookings/:id/cancel` | 🔑 | Cancel booking and queue refund via transactional outbox |
| `POST` / `GET` | `/v1/bookings/:id/confirm`, `/integrity-audit` | 🛡️ | Admin manual confirm or overlap integrity audit |
| `POST` | `/v1/payments/order`, `/verify`, `/demo-confirm` | 🔑 | Create Razorpay order, verify checkout HMAC, or demo-confirm |
| `POST` | `/v1/payments/webhook/razorpay` | 🌐 | Raw-body HMAC-verified Razorpay payment webhook |
| `POST` | `/v1/payments/refund`, `/reconcile` | 🛡️ | Admin manual refund or stale order reconciliation |
| `POST` / `GET` | `/v1/payouts/bank-account`, `/earnings`, `/`, `/:id` | 🔑 | Host bank onboarding, earnings summary, and payout history |
| `POST` / `GET` | `/v1/payouts/admin/schedule`, `/process-batch`, `/host/:hostId/*` | 🛡️ | Admin payout scheduling and batch processing |
| `POST` / `GET` | `/v1/disputes`, `/:id`, `/:id/evidence` | 🔑 | Raise booking dispute and attach evidence |
| `GET` / `POST` | `/v1/disputes/admin/*` | 🛡️ | Admin dispute queue, assignment, and financial resolution |
| `GET`/`POST`/`PATCH` | `/v1/notifications`, `/preferences`, `/devices`, `/read-all`, `/:id/read` | 🔑 | In-app inbox, channel preferences, quiet hours, push device tokens |
| `GET` / `POST` | `/v1/admin/overview`, `/listings`, `/listings/:id/review`, `/users` | 🛡️ | Admin dashboard metrics, listing approval/rejection, user search |
| `GET` | `/v1/observability/health`, `/health/detailed`, `/metrics`, `/metrics/json` | 🌐 | Liveness, DB/Redis readiness, and Prometheus metrics |

</details>

---

## Security, Auth & Capabilities

```mermaid
flowchart LR
    Req[API Request] --> RL{Redis Rate Limit OK?}
    RL -->|No| E429[429 RATE_LIMITED]
    RL -->|Yes| Auth{Bearer EdDSA JWT?}
    Auth -->|Public Route| Handler[Controller]
    Auth -->|Missing / Invalid| E401[401 UNAUTHENTICATED]
    Auth -->|Valid Signature| Revoked{Session Family Revoked?}
    Revoked -->|Redis / DB Revoked| E401
    Revoked -->|Active| Cap{Has Required Capability?}
    Cap -->|No| E403[403 FORBIDDEN]
    Cap -->|Yes| Handler
```

- **EdDSA Access JWT Claims**: `sub` (user UUID), `sid` (session family ID), `aud` (`app` | `admin`), `capabilities` (`['booking', 'listing', 'kyc', 'admin']`), `iss` (`parkshare`), `jti`, `iat`, `exp`.
- **Redis Sliding-Window Rate Limits** (`rateLimit.middleware.ts`):
  - Global `/v1`: `100 req / 60s` per IP
  - Auth endpoints: `10 req / 60s` per IP
  - OTP Request: `3 req / 1h` per phone/IP | OTP Verify: `5 req / 5m` per phone/IP
  - Search & Maps: `30 req / 60s` per IP
  - Booking & Payment Order: `5 req / 60s` per user/IP

---

## Booking State Machine & Financial Ledger

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT : "createBooking() (10m hold)"
    PENDING_PAYMENT --> CONFIRMED : "payment_captured (HMAC / webhook)"
    PENDING_PAYMENT --> EXPIRED : "hold_expired (sweeper)"
    PENDING_PAYMENT --> CANCELLED_BY_RENTER : "cancelled_by_renter"
    PENDING_PAYMENT --> CANCELLED_BY_HOST : "cancelled_by_host"

    EXPIRED --> CONFIRMED : "late payment revival (if bay free)"
    CONFIRMED --> ACTIVE : "started (startAt reached)"
    CONFIRMED --> CANCELLED_BY_RENTER : "cancelled_by_renter -> Outbox refund"
    CONFIRMED --> CANCELLED_BY_HOST : "cancelled_by_host -> Outbox refund"

    ACTIVE --> COMPLETED : "completed (endAt reached) -> Schedule payout"
    COMPLETED --> [*]
    CANCELLED_BY_RENTER --> [*]
    CANCELLED_BY_HOST --> [*]
```

Every captured payment writes balanced double-entry rows in `ledger_entries`:
- `+RENTER_PAYMENT` (total collected from driver)
- `-PLATFORM_FEE` (platform service fee)
- `-GST_PAYABLE` (18% GST on platform fee + optional host GST)
- `-HOST_PAYABLE` (net amount owed to host, settled via `PAYOUT`)

---

## Database Design & Spatial Constraints

After pushing `server/prisma/schema.prisma`, `npm run db:init` executes `server/prisma/init-constraints.sql`:

1. **PostgreSQL Extensions**: `postgis`, `btree_gist`, and `pgcrypto`.
2. **Double-Booking Exclusion**: `bookings_no_overlap` using `GIST (space_id WITH =, blocked_range WITH &&)` filtered to `status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE')`.
3. **Interval Integrity**: `bookings_valid_range` check ensuring `start_at < end_at AND NOT isempty(blocked_range)`.
4. **Spatial GiST Indexes**: `listings_location_gix` (exact `location`) and `listings_public_location_gix` (fuzzed `public_location` used by `ST_DWithin` search queries).
5. **UUIDv7 Primary Keys**: `generateId()` (`server/src/utils/ids.ts`) generates time-ordered 48-bit-timestamp UUIDv7 identifiers for improved B-tree index locality over random UUIDv4.

---

## Getting Started

### Prerequisites

- **Node.js 22+** and **npm 10+**
- **Docker & Docker Compose**
- **OpenSSL** (for Ed25519 keypair generation)

### 1. Install Dependencies & Generate JWT Keys

```bash
npm run install:all
npm run keys:gen
```

> `npm run keys:gen` generates Ed25519 keys in `.keys/jwt.pem` and `.keys/jwt.pub`.

### 2. Start Infrastructure (Docker)

```bash
npm run db:up
```

This starts **PostGIS (`5432`)**, **Redis (`6379`)**, **SeaweedFS S3 (`9000`)**, and **Mailpit (`8025` / `1025`)**.

### 3. Initialize Schema, Constraints & Seed Data

```bash
npm run db:init
npm run seed
```

`db:init` pushes the Prisma schema and applies `server/prisma/init-constraints.sql`. `seed` populates Bengaluru demo listings, bays, sample bookings, and test accounts (`renter@parkshare.test` / `+919999999999`, `host@parkshare.test` / `+918888888888`, `admin@parkshare.test` / `+917777777777`).

### 4. Run Frontend & Backend

```bash
npm run dev
```

| Service | URL |
|---------|-----|
| **Web Frontend (Vite)** | `http://localhost:5173` (proxies `/v1`, `/health`, `/uploads` → `:3000`) |
| **REST API** | `http://localhost:3000/v1` |
| **Health Check** | `http://localhost:3000/health` |
| **Swagger UI** | `http://localhost:3000/docs` |
| **Mailpit Email UI** | `http://localhost:8025` |

### 5. Typecheck, Build & Test

```bash
npm run typecheck    # TypeScript check across server/ and client/
npm run build        # Production build for server/ and client/
npm test             # Jest (server/tests/*.spec.ts) + Vitest (client/src/utils/__tests__/*.test.ts)
npm --prefix server run test:int   # Integration suite (Testcontainers)
```

---

## Docker Compose Services

| Container | Image | Port(s) | Purpose |
|-----------|-------|---------|---------|
| `parkshare-db` | `postgis/postgis:16-3.4` | `5432` | PostgreSQL 16 + PostGIS 3.4 + `btree_gist` |
| `parkshare-redis` | `redis:7-alpine` | `6379` | Sliding-window rate limiting, session revocation, BullMQ |
| `parkshare-storage` | `chrislusf/seaweedfs:latest` | `9000` (`8333`) | Local S3-compatible object storage (`STORAGE_PROVIDER=s3`) |
| `parkshare-mailpit` | `axllent/mailpit:latest` | `8025` (UI), `1025` (SMTP) | Local email verification & notification capture |

---

## API Request Examples

<details>
<summary><b>🔐 1. Authenticate via Phone OTP</b></summary>

```bash
# Request OTP (returns devOtp when EXPOSE_DEV_OTP=true in .env)
curl -X POST http://localhost:3000/v1/auth/otp/request \
  -H "Content-Type: application/json" \
  -d '{"phone":"+919999999999"}'

# Verify OTP & obtain EdDSA accessToken + refreshToken
curl -X POST http://localhost:3000/v1/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"phone":"+919999999999","code":"123456","deviceId":"web-chrome-01"}'
```

</details>

<details>
<summary><b>📍 2. Search Nearby Parking (PostGIS)</b></summary>

```bash
curl "http://localhost:3000/v1/search?lat=12.9352&lng=77.6245&radiusM=3000&start=2026-12-12T04:00:00Z&end=2026-12-12T06:00:00Z&vehicleClass=HATCHBACK&sort=distance"
```

</details>

<details>
<summary><b>🔒 3. Hold a Parking Bay & Confirm Payment</b></summary>

```bash
# Create 10-minute PENDING_PAYMENT hold
curl -X POST http://localhost:3000/v1/bookings \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "listingId": "<LISTING_UUID>",
    "vehicleId": "<VEHICLE_UUID>",
    "startAt": "2026-12-12T04:00:00Z",
    "endAt": "2026-12-12T06:00:00Z",
    "idempotencyKey": "book-req-001"
  }'

# Confirm in dev mode (when ALLOW_DEMO_PAYMENTS=true)
curl -X POST http://localhost:3000/v1/payments/demo-confirm \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"bookingId": "<BOOKING_UUID>", "outcome": "captured"}'
```

</details>

---

## Project Structure

```text
ParkShare/
├── docker-compose.yml                # PostGIS 16, Redis 7, SeaweedFS S3, Mailpit
├── package.json                      # Root orchestration scripts (dev, db:init, seed, test)
├── .env                              # Runtime configuration (Zod-validated in server/src/config/env.ts)
├── .keys/                            # Ed25519 JWT signing keys (jwt.pem / jwt.pub)
│
├── client/                           # React 18 + Vite + Tailwind CSS SPA (:5173)
│   ├── vite.config.ts                # Dev server & /v1, /health, /uploads proxy
│   └── src/
│       ├── App.tsx                   # Route definitions & auth/capability hydration
│       ├── pages/                    # Home, Explore, ListingDetail, Bookings, BookingDetail,
│       │                             # HostStudio, HostListingEditor, Account, AdminConsole, Login
│       ├── components/
│       │   ├── auth/                 # GoogleSignInButton
│       │   ├── driver/               # PriceBreakdownList
│       │   ├── layout/               # AppShell
│       │   ├── map/                  # ParkingMap (Leaflet + markers + routing)
│       │   └── ui/                   # Reusable UI Primitives
│       ├── services/api.ts           # Typed Axios client + 401 refresh-token interceptor
│       ├── stores/authStore.ts       # Zustand persisted auth & capability store
│       └── utils/                    # geolocation.ts (300m threshold), format.ts, driverUtils.ts, hostUtils.ts
│
└── server/                           # Express + Prisma + Redis REST API (:3000)
    ├── prisma/
    │   ├── schema.prisma             # 21-model PostgreSQL/PostGIS data model
    │   ├── init-constraints.sql      # PostGIS, btree_gist bookings_no_overlap & GiST indexes
    │   └── seed.ts                   # Bengaluru listings, bays, demo accounts & bookings
    ├── tests/                        # 17 Jest unit & Testcontainers integration specs
    └── src/
        ├── index.ts                  # Express app bootstrap, raw webhook body, Sweeper startup
        ├── config/                   # container.ts (lazy facades), env.ts (Zod), cors.ts
        ├── middleware/               # auth.middleware.ts, rateLimit, validation, error (RFC 7807), openapi
        ├── routes/                   # 16 Express route modules mounted under /v1/*
        ├── controllers/              # 15 thin HTTP controllers
        ├── services/                 # Core business facades, razorpay/maps adapters, storage/
        ├── jobs/sweeper.job.ts       # 60s background sweeper (holds, lifecycle, outbox refunds, payouts)
        └── utils/                    # availability.resolver.ts, pricing.strategy.ts, entities, jwt, clock, ids
```
