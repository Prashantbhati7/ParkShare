-- ParkShare PostgreSQL extensions, constraints, and spatial GiST indexes.
-- Idempotent script executed via `pnpm db:init` after `prisma db push`.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Prevent overlapping blocking bookings on the same physical space.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap'
  ) THEN
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_no_overlap
      EXCLUDE USING gist (space_id WITH =, blocked_range WITH &&)
      WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE'));
  END IF;
END $$;

-- Ensure booking timestamps and blocked_range form a non-empty valid interval.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_valid_range'
  ) THEN
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_valid_range
      CHECK (start_at < end_at AND NOT isempty(blocked_range));
  END IF;
END $$;

-- Spatial GiST indexes for geo radius and distance queries on listings.
CREATE INDEX IF NOT EXISTS listings_location_gix
  ON listings USING gist (location);

CREATE INDEX IF NOT EXISTS listings_public_location_gix
  ON listings USING gist (public_location);
