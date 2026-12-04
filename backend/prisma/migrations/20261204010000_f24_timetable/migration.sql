BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE TABLE app.reservations (
  id UUID PRIMARY KEY,
  "spaceId" UUID NOT NULL REFERENCES app.spaces(id) ON DELETE CASCADE,
  "organizerId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  "startAt" TIMESTAMPTZ(3) NOT NULL,
  "endAt" TIMESTAMPTZ(3) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'CONFIRMED' CHECK(status IN ('CONFIRMED','CANCELLED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK("startAt"<"endAt")
);
CREATE INDEX reservations_day_idx ON app.reservations("spaceId","startAt","endAt");

CREATE TABLE app.space_blocks (
  id UUID PRIMARY KEY,
  "spaceId" UUID NOT NULL REFERENCES app.spaces(id) ON DELETE CASCADE,
  "createdById" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  "startAt" TIMESTAMPTZ(3) NOT NULL,
  "endAt" TIMESTAMPTZ(3) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','RELEASED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK("startAt"<"endAt")
);
CREATE INDEX space_blocks_day_idx ON app.space_blocks("spaceId","startAt","endAt");

REVOKE ALL ON app.reservations,app.space_blocks FROM PUBLIC,space_hub_app;
GRANT SELECT ON app.reservations,app.space_blocks TO space_hub_app;
COMMIT;
