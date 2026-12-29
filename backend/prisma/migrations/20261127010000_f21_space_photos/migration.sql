BEGIN;
ALTER TABLE app.spaces ADD COLUMN "photoSet" VARCHAR(184) NOT NULL DEFAULT '';
CREATE TABLE app.photo_storage_objects (
  id UUID PRIMARY KEY,
  "keyId" VARCHAR(32) NOT NULL,
  "cipherSha256" VARCHAR(64),
  "cipherByteSize" INTEGER,
  state VARCHAR(16) NOT NULL DEFAULT 'STAGED',
  "leaseUntil" TIMESTAMPTZ(3) NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  "retryAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastErrorCode" VARCHAR(32),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT photo_storage_shape CHECK (
    state IN ('STAGED','ATTACHED','DELETE_PENDING','DELETE_FAILED')
    AND (("cipherSha256" IS NULL AND "cipherByteSize" IS NULL)
      OR ("cipherSha256" IS NOT NULL AND "cipherByteSize" IS NOT NULL AND "cipherSha256" ~ '^[a-f0-9]{64}$' AND "cipherByteSize" BETWEEN 29 AND 5000028))
    AND (state<>'ATTACHED' OR "cipherSha256" IS NOT NULL)
    AND (state<>'DELETE_FAILED' OR attempts=5)
    AND ("lastErrorCode" IS NULL OR "lastErrorCode"='FILE_CLEANUP_FAILED')
  )
);
CREATE INDEX photo_storage_cleanup_idx ON app.photo_storage_objects(state,"retryAt","leaseUntil");
CREATE TABLE app.space_photos (
  id UUID PRIMARY KEY,
  "spaceId" UUID NOT NULL REFERENCES app.spaces(id) ON DELETE CASCADE,
  "storageObjectId" UUID NOT NULL UNIQUE REFERENCES app.photo_storage_objects(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 4),
  width INTEGER NOT NULL CHECK(width BETWEEN 1 AND 2048),
  height INTEGER NOT NULL CHECK(height BETWEEN 1 AND 2048),
  "byteSize" INTEGER NOT NULL CHECK("byteSize" BETWEEN 1 AND 5000000),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT space_photos_position_key UNIQUE("spaceId",position) DEFERRABLE INITIALLY DEFERRED
);
CREATE OR REPLACE FUNCTION app.protect_space() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.version IS DISTINCT FROM 1 OR NEW.status IS DISTINCT FROM 'ACTIVE' THEN
      RAISE EXCEPTION 'Initial space must be active version one';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW."floorId" IS DISTINCT FROM OLD."floorId"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'Space identity and version are protected';
    END IF;
    IF (NEW.name,NEW.type,NEW.capacity,NEW.guide,NEW.status,NEW."amenitySet",NEW."photoSet")
      IS DISTINCT FROM (OLD.name,OLD.type,OLD.capacity,OLD.guide,OLD.status,OLD."amenitySet",OLD."photoSet") THEN
      NEW.version := OLD.version+1;
    ELSE
      NEW."updatedAt" := OLD."updatedAt";
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER TABLE app.space_events DROP CONSTRAINT space_events_shape;
ALTER TABLE app.space_events ADD CONSTRAINT space_events_shape CHECK(array_position("changedFields",NULL) IS NULL AND (
  (action='CREATED' AND "previousVersion" IS NULL AND "nextVersion"=1 AND reason IS NULL
    AND "changedFields"=ARRAY['name','type','capacity','guide','amenities','status']::text[])
  OR (action='UPDATED' AND "previousVersion" IS NOT NULL AND "previousVersion">=1
    AND "nextVersion"="previousVersion"+1 AND cardinality("changedFields") BETWEEN 1 AND 6
    AND "changedFields"=array_remove(ARRAY[
      CASE WHEN 'name'=ANY("changedFields") THEN 'name' END,
      CASE WHEN 'type'=ANY("changedFields") THEN 'type' END,
      CASE WHEN 'capacity'=ANY("changedFields") THEN 'capacity' END,
      CASE WHEN 'guide'=ANY("changedFields") THEN 'guide' END,
      CASE WHEN 'amenities'=ANY("changedFields") THEN 'amenities' END,
      CASE WHEN 'photos'=ANY("changedFields") THEN 'photos' END
    ]::text[],NULL) AND reason IS NULL)
  OR (action IN ('DEACTIVATED','REACTIVATED') AND "previousVersion" IS NOT NULL AND "previousVersion">=1
    AND "nextVersion"="previousVersion"+1 AND "changedFields"=ARRAY['status']::text[]
    AND reason IS NOT NULL AND char_length(reason)>0 AND reason=app.building_trim(reason)
    AND reason !~ U&'[\0001-\0008\000B\000C\000E-\001F\007F-\009F]')
));
CREATE FUNCTION app.check_space_photos() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
DECLARE target UUID; stored TEXT; actual TEXT; count_rows INTEGER; minimum INTEGER; maximum INTEGER;
BEGIN
  IF TG_TABLE_NAME='spaces' THEN target := COALESCE(NEW.id,OLD.id);
  ELSE target := COALESCE(NEW."spaceId",OLD."spaceId"); END IF;
  SELECT "photoSet" INTO stored FROM app.spaces WHERE id=target;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT COALESCE(string_agg(id::text,',' ORDER BY position),''),count(*),min(position),max(position)
    INTO actual,count_rows,minimum,maximum FROM app.space_photos WHERE "spaceId"=target;
  IF stored IS DISTINCT FROM actual OR count_rows>5
    OR (count_rows>0 AND (minimum<>0 OR maximum<>count_rows-1)) THEN
    RAISE EXCEPTION 'Space photos must match ordered photo set' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER spaces_photos_consistent AFTER INSERT OR UPDATE ON app.spaces
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_space_photos();
CREATE CONSTRAINT TRIGGER photos_spaces_consistent AFTER INSERT OR UPDATE OR DELETE ON app.space_photos
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_space_photos();
CREATE FUNCTION app.protect_photo_storage() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.state<>'STAGED' OR NEW.attempts<>0 OR NEW."cipherSha256" IS NOT NULL OR NEW."cipherByteSize" IS NOT NULL
      OR NEW."leaseUntil"<=clock_timestamp() OR NEW."leaseUntil">clock_timestamp()+interval '5 minutes 1 second' THEN
      RAISE EXCEPTION 'Invalid initial photo journal';
    END IF;
  ELSIF NEW.id IS DISTINCT FROM OLD.id OR NEW."keyId" IS DISTINCT FROM OLD."keyId"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW."leaseUntil" IS DISTINCT FROM OLD."leaseUntil"
    OR (OLD."cipherSha256" IS NOT NULL AND (NEW."cipherSha256",NEW."cipherByteSize") IS DISTINCT FROM (OLD."cipherSha256",OLD."cipherByteSize"))
    OR (OLD.state<>'STAGED' AND (NEW."cipherSha256",NEW."cipherByteSize") IS DISTINCT FROM (OLD."cipherSha256",OLD."cipherByteSize"))
    OR NOT ((OLD.state='STAGED' AND NEW.state IN ('STAGED','ATTACHED','DELETE_PENDING'))
      OR (OLD.state='ATTACHED' AND NEW.state IN ('ATTACHED','DELETE_PENDING'))
      OR (OLD.state='DELETE_PENDING' AND NEW.state IN ('DELETE_PENDING','DELETE_FAILED'))
      OR (OLD.state='DELETE_FAILED' AND NEW.state='DELETE_PENDING' AND NEW.attempts=0))
    OR (NOT (OLD.state='DELETE_FAILED' AND NEW.state='DELETE_PENDING') AND (NEW.attempts<OLD.attempts OR NEW.attempts>OLD.attempts+1)) THEN
    RAISE EXCEPTION 'Photo journal identity or transition is protected';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER photo_storage_protected BEFORE INSERT OR UPDATE ON app.photo_storage_objects
  FOR EACH ROW EXECUTE FUNCTION app.protect_photo_storage();
CREATE FUNCTION app.check_photo_storage_reference() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
DECLARE target UUID; current_state TEXT; references_count INTEGER;
BEGIN
  IF TG_TABLE_NAME='photo_storage_objects' THEN target:=COALESCE(NEW.id,OLD.id);
  ELSE target:=COALESCE(NEW."storageObjectId",OLD."storageObjectId"); END IF;
  SELECT state INTO current_state FROM app.photo_storage_objects WHERE id=target;
  SELECT count(*) INTO references_count FROM app.space_photos WHERE "storageObjectId"=target;
  IF (current_state='ATTACHED' AND references_count<>1) OR (current_state IS DISTINCT FROM 'ATTACHED' AND references_count<>0) THEN
    RAISE EXCEPTION 'Photo journal reference mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER photo_storage_reference_consistent AFTER INSERT OR UPDATE OR DELETE ON app.photo_storage_objects
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_photo_storage_reference();
CREATE CONSTRAINT TRIGGER photo_reference_consistent AFTER INSERT OR UPDATE OR DELETE ON app.space_photos
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_photo_storage_reference();
CREATE FUNCTION app.queue_deleted_photo() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  UPDATE app.photo_storage_objects SET state='DELETE_PENDING',"retryAt"=clock_timestamp()
    WHERE id=OLD."storageObjectId" AND state='ATTACHED';
  RETURN OLD;
END $$;
CREATE TRIGGER photo_deleted AFTER DELETE ON app.space_photos FOR EACH ROW EXECUTE FUNCTION app.queue_deleted_photo();
REVOKE ALL ON FUNCTION app.check_space_photos(),app.protect_photo_storage(),app.check_photo_storage_reference(),app.queue_deleted_photo() FROM PUBLIC;
GRANT UPDATE("photoSet") ON app.spaces TO space_hub_app;
GRANT SELECT,INSERT,DELETE ON app.space_photos,app.photo_storage_objects TO space_hub_app;
GRANT UPDATE(position) ON app.space_photos TO space_hub_app;
GRANT UPDATE(state,"cipherSha256","cipherByteSize",attempts,"retryAt","lastErrorCode") ON app.photo_storage_objects TO space_hub_app;
COMMIT;
