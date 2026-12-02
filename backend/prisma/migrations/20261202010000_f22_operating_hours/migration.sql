BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

ALTER TABLE app.buildings ADD COLUMN "operatingRevision" INTEGER NOT NULL DEFAULT 0 CHECK ("operatingRevision">=0);
ALTER TABLE app.spaces ADD COLUMN "operatingRevision" INTEGER NOT NULL DEFAULT 0 CHECK ("operatingRevision">=0);

CREATE TABLE app.operating_policies (
  id UUID PRIMARY KEY,
  "buildingId" UUID UNIQUE REFERENCES app.buildings(id) ON DELETE CASCADE,
  "spaceId" UUID UNIQUE REFERENCES app.spaces(id) ON DELETE CASCADE,
  mode VARCHAR(8) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT operating_target CHECK (("buildingId" IS NOT NULL)::int+("spaceId" IS NOT NULL)::int=1),
  CONSTRAINT operating_mode CHECK (mode IN ('WEEKLY','INHERIT') AND ("buildingId" IS NULL OR mode='WEEKLY'))
);
CREATE TABLE app.operating_windows (
  "policyId" UUID NOT NULL REFERENCES app.operating_policies(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
  "startMinute" INTEGER NOT NULL,
  "endMinute" INTEGER NOT NULL,
  PRIMARY KEY("policyId",weekday,"startMinute"),
  CONSTRAINT operating_minutes CHECK(0<="startMinute" AND "startMinute"<"endMinute" AND "endMinute"<=1440)
);
CREATE TABLE app.operating_closures (
  "policyId" UUID NOT NULL REFERENCES app.operating_policies(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY("policyId",date)
);
CREATE TABLE app.operating_policy_events (
  id UUID PRIMARY KEY,
  "policyId" UUID NOT NULL REFERENCES app.operating_policies(id) ON DELETE CASCADE,
  "actorUserId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  action VARCHAR(24) NOT NULL CHECK(action IN ('POLICY_UPDATED','CLOSURE_ADDED','CLOSURE_REMOVED')),
  "previousVersion" INTEGER NOT NULL CHECK("previousVersion">=0),
  "nextVersion" INTEGER NOT NULL CHECK("nextVersion"="previousVersion"+1),
  "changedFields" TEXT[] NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT operating_event_fields CHECK(
    (action='POLICY_UPDATED' AND "changedFields"=ARRAY['mode','windows']::text[])
    OR (action IN ('CLOSURE_ADDED','CLOSURE_REMOVED') AND "changedFields"=ARRAY['closures']::text[])
  )
);
CREATE INDEX operating_policy_events_page_idx ON app.operating_policy_events("policyId","createdAt",id);

CREATE FUNCTION app.protect_operating_policy() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.version<>1 THEN RAISE EXCEPTION 'Initial operating version must be one'; END IF;
  ELSE
    IF (NEW.id,NEW."buildingId",NEW."spaceId",NEW."createdAt") IS DISTINCT FROM (OLD.id,OLD."buildingId",OLD."spaceId",OLD."createdAt")
      OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Operating identity/version protected'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER operating_policy_protected BEFORE INSERT OR UPDATE ON app.operating_policies
FOR EACH ROW EXECUTE FUNCTION app.protect_operating_policy();

CREATE FUNCTION app.protect_operating_window() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
DECLARE policy_mode TEXT; existing_count INTEGER;
BEGIN
  SELECT mode INTO policy_mode FROM app.operating_policies WHERE id=NEW."policyId" FOR UPDATE;
  IF policy_mode IS DISTINCT FROM 'WEEKLY' THEN RAISE EXCEPTION 'Inherited policy cannot contain windows'; END IF;
  SELECT count(*) INTO existing_count FROM app.operating_windows w
    WHERE w."policyId"=NEW."policyId" AND w.weekday=NEW.weekday
    AND (TG_OP='INSERT' OR (w.weekday,w."startMinute") IS DISTINCT FROM (OLD.weekday,OLD."startMinute"));
  IF existing_count>=4 OR EXISTS(SELECT 1 FROM app.operating_windows w
    WHERE w."policyId"=NEW."policyId" AND w.weekday=NEW.weekday
    AND (TG_OP='INSERT' OR (w.weekday,w."startMinute") IS DISTINCT FROM (OLD.weekday,OLD."startMinute"))
    AND w."startMinute"<NEW."endMinute" AND NEW."startMinute"<w."endMinute") THEN
    RAISE EXCEPTION 'Operating windows overlap or exceed limit';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER operating_window_protected BEFORE INSERT OR UPDATE ON app.operating_windows
FOR EACH ROW EXECUTE FUNCTION app.protect_operating_window();

CREATE FUNCTION app.check_operating_shape() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
DECLARE policy_id UUID;
BEGIN
  IF TG_TABLE_NAME='operating_policies' THEN policy_id:=COALESCE(NEW.id,OLD.id);
  ELSE policy_id:=COALESCE(NEW."policyId",OLD."policyId"); END IF;
  IF EXISTS(SELECT 1 FROM app.operating_policies p WHERE p.id=policy_id AND p.mode='INHERIT'
    AND EXISTS(SELECT 1 FROM app.operating_windows w WHERE w."policyId"=p.id)) THEN
    RAISE EXCEPTION 'Inherited policy cannot contain windows';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER operating_policy_shape AFTER INSERT OR UPDATE ON app.operating_policies
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_operating_shape();
CREATE CONSTRAINT TRIGGER operating_window_shape AFTER INSERT OR UPDATE OR DELETE ON app.operating_windows
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_operating_shape();

-- Additive defaults only: no existing business row, account or photo is changed.
INSERT INTO app.operating_policies(id,"buildingId",mode) SELECT gen_random_uuid(),id,'WEEKLY' FROM app.buildings;
INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute")
SELECT p.id,day,0,1440 FROM app.operating_policies p CROSS JOIN generate_series(0,6) day WHERE p."buildingId" IS NOT NULL;

-- Keep generated resource versions and immutable identity checks, including F21 photoSet.
CREATE OR REPLACE FUNCTION app.protect_building() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.version IS DISTINCT FROM 1 OR NEW.status IS DISTINCT FROM 'ACTIVE' OR NEW."operatingRevision"<>0 THEN
      RAISE EXCEPTION 'Initial building state must be ACTIVE version one';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW."timeZone" IS DISTINCT FROM OLD."timeZone"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW.version IS DISTINCT FROM OLD.version
      OR NEW."operatingRevision" NOT IN (OLD."operatingRevision",OLD."operatingRevision"+1) THEN
      RAISE EXCEPTION 'Building identity/time zone/version protected';
    END IF;
    IF (NEW.name,NEW.address,NEW."locationGuide",NEW.status,NEW."operatingRevision")
      IS DISTINCT FROM (OLD.name,OLD.address,OLD."locationGuide",OLD.status,OLD."operatingRevision") THEN
      NEW.version:=OLD.version+1;
    ELSE NEW."updatedAt":=OLD."updatedAt"; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION app.protect_space() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.version IS DISTINCT FROM 1 OR NEW.status IS DISTINCT FROM 'ACTIVE' OR NEW."operatingRevision"<>0 THEN
      RAISE EXCEPTION 'Initial space must be active version one';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW."floorId" IS DISTINCT FROM OLD."floorId"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW.version IS DISTINCT FROM OLD.version
      OR NEW."operatingRevision" NOT IN (OLD."operatingRevision",OLD."operatingRevision"+1) THEN
      RAISE EXCEPTION 'Space identity and version protected';
    END IF;
    IF (NEW.name,NEW.type,NEW.capacity,NEW.guide,NEW.status,NEW."amenitySet",NEW."photoSet",NEW."operatingRevision")
      IS DISTINCT FROM (OLD.name,OLD.type,OLD.capacity,OLD.guide,OLD.status,OLD."amenitySet",OLD."photoSet",OLD."operatingRevision") THEN
      NEW.version:=OLD.version+1;
    ELSE NEW."updatedAt":=OLD."updatedAt"; END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app.protect_operating_policy(),app.protect_operating_window(),app.check_operating_shape() FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON app.operating_policies TO space_hub_app;
GRANT SELECT,INSERT,DELETE ON app.operating_windows,app.operating_closures TO space_hub_app;
GRANT SELECT,INSERT ON app.operating_policy_events TO space_hub_app;
GRANT UPDATE("operatingRevision") ON app.buildings,app.spaces TO space_hub_app;
COMMIT;
