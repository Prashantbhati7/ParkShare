# ParkShare — Urban Parking Marketplace

ParkShare is a full-stack on-demand parking marketplace built with **React + Vite** in [`/client`](file:///Users/prashant/ParkShare/client) and **Node.js + Express + Prisma (PostgreSQL/PostGIS + Redis)** in [`/server`](file:///Users/prashant/ParkShare/server), managed with standard **npm**.

---

## Project Structure

```text
ParkShare/
├── client/                  # React + Vite + Tailwind frontend (port 5173)
│   ├── index.html
│   └── src/
│       ├── index.tsx        # React entry point (React Query + Router)
│       ├── App.tsx          # Route definitions & auth hydration
│       ├── pages/           # Explore, ListingDetail, Bookings, HostStudio, Account, Admin, Login
│       ├── components/      # UI primitives, Leaflet ParkingMap, GoogleSignInButton, AppShell
│       ├── services/api.ts  # Typed Axios client with JWT auto-refresh interceptor
│       ├── stores/          # Zustand auth & capability state
│       └── utils/           # Formatting, booking windows, host helpers
│
├── server/                  # Express + Prisma + Redis REST API (port 3000)
│   ├── prisma/              # Schema, PostGIS + booking overlap SQL constraints, seed script
│   ├── tests/               # Jest unit & route test suites
│   └── src/
│       ├── index.ts         # Express app bootstrap & middleware pipeline
│       ├── config/          # Zod .env config, CORS, service container
│       ├── middleware/      # JWT auth, rate limiting, Zod validation, RFC 7807 error handler
│       ├── routes/          # Express route definitions mounted at /v1/*
│       ├── controllers/     # Thin HTTP handlers delegating to services
│       ├── services/        # Business logic, Razorpay, Maps, StorageService (local/S3/Cloudinary)
│       ├── jobs/            # In-process background sweeper (holds, lifecycle, refunds, payouts)
│       └── utils/           # Availability resolver, pricing strategies, JWT/OAuth, entities
│
├── docs/                    # Architecture, database, API, security & feature specifications
├── docker-compose.yml       # Local PostgreSQL+PostGIS, Redis, SeaweedFS S3, Mailpit
├── .env / .env.example      # Runtime environment configuration
└── package.json             # Root npm scripts to run client & server together
```

---

## Quick Start

### 1. Start Infrastructure & Initialize Database
```bash
npm run db:up        # Start PostgreSQL/PostGIS, Redis, SeaweedFS, Mailpit
npm run install:all  # Install npm dependencies in root, server/, and client/
npm run keys:gen     # (First time only) Generate EdDSA JWT keys in .keys/
npm run db:init      # Push Prisma schema + apply exclusion & spatial indexes
npm run seed         # Seed Bengaluru listings, spaces, sample bookings & demo accounts
```

### 2. Run Both Frontend & Backend
```bash
npm run dev
```
- **Frontend**: `http://localhost:5173` (Vite proxies `/v1`, `/health`, and `/uploads` to `:3000`)
- **Backend API**: `http://localhost:3000` (`/health`, `/docs`, `/v1/*`)

Or run separately in two terminals:
```bash
cd server && npm run dev
cd client && npm run dev
```

### 3. Build, Typecheck & Tests
```bash
npm run typecheck    # TypeScript check across server/ and client/
npm run build        # Production build for server/ and client/
npm test             # Run Jest (server/) and Vitest (client/) suites
```

---

## Interview Highlights
- **MVC + Service Layer (`/server`)**: Express routes validate requests with Zod middleware and delegate through thin controllers to domain services.
- **Double-Booking Prevention**: Application availability resolution (`countContinuouslyFreeSpaces` in listing timezone) backed by a PostgreSQL `btree_gist` exclusion constraint (`bookings_no_overlap`) on `(space_id, blocked_period)` so two concurrent bookings can never occupy the same bay.
- **Swappable Storage Service**: `StorageService` interface (`upload`, `getUploadTarget`, `getPublicUrl`, `delete`) with drop-in `LocalStorageService`, `S3StorageService`, and `CloudinaryStorageService` switched via `STORAGE_PROVIDER`.
- **Auth & Capabilities**: Passwordless Phone OTP + Google OAuth (`POST /v1/auth/oauth/google`), EdDSA short-lived access JWTs with sliding refresh-token rotation, and explicit capability flags (`canBook`, `canList`, `isAdmin`).
