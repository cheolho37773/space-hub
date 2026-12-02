BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
ALTER TABLE app.floors ADD COLUMN "operatingRevision" INTEGER NOT NULL DEFAULT 0 CHECK ("operatingRevision">=0);
ALTER TABLE app.operating_policies ADD COLUMN "floorId" UUID UNIQUE REFERENCES app.floors(id) ON DELETE CASCADE;
ALTER TABLE app.operating_policies DROP CONSTRAINT operating_target;
ALTER TABLE app.operating_policies ADD CONSTRAINT operating_target CHECK (
  ("buildingId" IS NOT NULL)::int+("floorId" IS NOT NULL)::int+("spaceId" IS NOT NULL)::int=1
);
-- Existing floor policies remain absent: lazy INHERIT preserves every current result.
CREATE OR REPLACE FUNCTION app.protect_operating_policy() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.version<>1 THEN RAISE EXCEPTION 'Initial operating version must be one'; END IF;
  ELSE
    IF (NEW.id,NEW."buildingId",NEW."floorId",NEW."spaceId",NEW."createdAt") IS DISTINCT FROM (OLD.id,OLD."buildingId",OLD."floorId",OLD."spaceId",OLD."createdAt")
      OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Operating identity/version protected'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION app.protect_floor() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.version IS DISTINCT FROM 1 OR NEW.status IS DISTINCT FROM 'ACTIVE' OR NEW."operatingRevision"<>0 THEN
      RAISE EXCEPTION 'Initial floor must be active version one';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW."buildingId" IS DISTINCT FROM OLD."buildingId"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW.version IS DISTINCT FROM OLD.version
      OR NEW."operatingRevision" NOT IN (OLD."operatingRevision",OLD."operatingRevision"+1) THEN
      RAISE EXCEPTION 'Floor identity and version are protected';
    END IF;
    IF (NEW.name,NEW."sortOrder",NEW.status,NEW."operatingRevision") IS DISTINCT FROM (OLD.name,OLD."sortOrder",OLD.status,OLD."operatingRevision") THEN
      NEW.version := OLD.version+1;
    ELSE
      NEW."updatedAt" := OLD."updatedAt";
    END IF;
  END IF;
  RETURN NEW;
END $$;

GRANT UPDATE("operatingRevision") ON app.floors TO space_hub_app;
COMMIT;
