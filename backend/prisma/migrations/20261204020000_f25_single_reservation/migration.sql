BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SET LOCAL search_path=app,pg_catalog;

-- Trusted extension requires database CREATE or prior administrator installation.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA app;
LOCK TABLE app.reservations,app.space_blocks IN ACCESS EXCLUSIVE MODE;
ALTER TABLE app.reservations
  ADD COLUMN title VARCHAR(100),
  ADD COLUMN description VARCHAR(1000),
  ADD COLUMN visibility VARCHAR(16) NOT NULL DEFAULT 'PRIVATE' CHECK(visibility IN ('PRIVATE','PUBLIC')),
  ADD CONSTRAINT reservations_title_check CHECK(title IS NULL OR length(btrim(title)) BETWEEN 1 AND 100);

CREATE TABLE app.reservation_participants (
  id UUID PRIMARY KEY,
  "reservationId" UUID NOT NULL REFERENCES app.reservations(id) ON DELETE CASCADE,
  "memberId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  kind VARCHAR(16) NOT NULL DEFAULT 'MEMBER' CHECK(kind='MEMBER'),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  UNIQUE("reservationId","memberId")
);
CREATE TABLE app.reservation_changes (
  id UUID PRIMARY KEY,
  "reservationId" UUID NOT NULL REFERENCES app.reservations(id) ON DELETE CASCADE,
  "actorId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  action VARCHAR(16) NOT NULL DEFAULT 'CREATED' CHECK(action='CREATED'),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("reservationId",version)
);
CREATE TABLE app.outbox_events (
  id UUID PRIMARY KEY,
  "reservationId" UUID NOT NULL REFERENCES app.reservations(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  kind VARCHAR(32) NOT NULL DEFAULT 'RESERVATION_CREATED' CHECK(kind='RESERVATION_CREATED'),
  state VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK(state='PENDING'),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("reservationId",version,kind)
);
CREATE TABLE app.space_occupancies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "spaceId" UUID NOT NULL REFERENCES app.spaces(id) ON DELETE CASCADE,
  "reservationId" UUID UNIQUE REFERENCES app.reservations(id) ON DELETE CASCADE,
  "blockId" UUID UNIQUE REFERENCES app.space_blocks(id) ON DELETE CASCADE,
  "startAt" TIMESTAMPTZ(3) NOT NULL,
  "endAt" TIMESTAMPTZ(3) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  CHECK(("reservationId" IS NULL)<>("blockId" IS NULL)),
  CHECK("startAt"<"endAt"),
  CONSTRAINT space_occupancies_no_overlap EXCLUDE USING gist
    ("spaceId" WITH =,tstzrange("startAt","endAt",'[)') WITH &&)
);
CREATE TABLE app.reservation_requests (
  id UUID PRIMARY KEY,
  "sessionId" UUID NOT NULL REFERENCES app.sessions(id) ON DELETE CASCADE,
  key UUID NOT NULL,
  fingerprint VARCHAR(64) NOT NULL,
  "reservationId" UUID REFERENCES app.reservations(id) ON DELETE SET NULL,
  warnings TEXT[] NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("sessionId",key)
);

-- Runs only for owner-controlled source triggers; runtime cannot call or write occupancy.
CREATE FUNCTION app.sync_space_occupancy() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF TG_TABLE_NAME='reservations' THEN
      DELETE FROM app.space_occupancies WHERE "reservationId"=OLD.id;
    ELSE
      DELETE FROM app.space_occupancies WHERE "blockId"=OLD.id;
    END IF;
    RETURN OLD;
  END IF;
  IF TG_TABLE_NAME='reservations' THEN
    IF NEW.status='CONFIRMED' THEN
      INSERT INTO app.space_occupancies("spaceId","reservationId","startAt","endAt",version)
        VALUES(NEW."spaceId",NEW.id,NEW."startAt",NEW."endAt",NEW.version)
        ON CONFLICT("reservationId") DO UPDATE SET "spaceId"=EXCLUDED."spaceId","startAt"=EXCLUDED."startAt","endAt"=EXCLUDED."endAt",version=EXCLUDED.version;
    ELSE
      DELETE FROM app.space_occupancies WHERE "reservationId"=NEW.id;
    END IF;
  ELSE
    IF NEW.status='ACTIVE' THEN
      INSERT INTO app.space_occupancies("spaceId","blockId","startAt","endAt",version)
        VALUES(NEW."spaceId",NEW.id,NEW."startAt",NEW."endAt",NEW.version)
        ON CONFLICT("blockId") DO UPDATE SET "spaceId"=EXCLUDED."spaceId","startAt"=EXCLUDED."startAt","endAt"=EXCLUDED."endAt",version=EXCLUDED.version;
    ELSE
      DELETE FROM app.space_occupancies WHERE "blockId"=NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app.sync_space_occupancy() FROM PUBLIC,space_hub_app;
CREATE TRIGGER reservation_occupancy AFTER INSERT OR UPDATE OR DELETE ON app.reservations
  FOR EACH ROW EXECUTE FUNCTION app.sync_space_occupancy();
CREATE TRIGGER block_occupancy AFTER INSERT OR UPDATE OR DELETE ON app.space_blocks
  FOR EACH ROW EXECUTE FUNCTION app.sync_space_occupancy();
INSERT INTO app.space_occupancies("spaceId","reservationId","startAt","endAt",version)
  SELECT "spaceId",id,"startAt","endAt",version FROM app.reservations WHERE status='CONFIRMED';
INSERT INTO app.space_occupancies("spaceId","blockId","startAt","endAt",version)
  SELECT "spaceId",id,"startAt","endAt",version FROM app.space_blocks WHERE status='ACTIVE';
REVOKE ALL ON app.reservation_participants,app.reservation_changes,app.outbox_events,app.space_occupancies,app.reservation_requests FROM PUBLIC,space_hub_app;
GRANT SELECT ON app.reservation_participants,app.reservation_changes,app.outbox_events,app.space_occupancies,app.reservation_requests TO space_hub_app;
GRANT INSERT ON app.reservations,app.reservation_participants,app.reservation_changes,app.outbox_events,app.reservation_requests TO space_hub_app;
COMMIT;
