BEGIN;

ALTER TABLE app.building_events ADD COLUMN "operationId" UUID;
ALTER TABLE app.floors ADD COLUMN status VARCHAR(8) NOT NULL DEFAULT 'ACTIVE'
  CHECK (status IN ('ACTIVE','INACTIVE'));
CREATE INDEX floors_status_idx ON app.floors("buildingId",status);
ALTER TABLE app.floor_events ALTER COLUMN action TYPE VARCHAR(16),
  ALTER COLUMN "actorUserId" DROP NOT NULL,
  ADD COLUMN reason VARCHAR(500),
  ADD COLUMN source VARCHAR(24) NOT NULL DEFAULT 'USER',
  ADD COLUMN "migrationKey" VARCHAR(64),
  ADD COLUMN "operationId" UUID,
  ADD COLUMN cause VARCHAR(24),
  DROP CONSTRAINT floor_events_shape;
ALTER TABLE app.space_events ALTER COLUMN "actorUserId" DROP NOT NULL,
  ADD COLUMN source VARCHAR(24) NOT NULL DEFAULT 'USER',
  ADD COLUMN "migrationKey" VARCHAR(64),
  ADD COLUMN "operationId" UUID,
  ADD COLUMN cause VARCHAR(24);

ALTER TABLE app.floor_events ADD CONSTRAINT floor_events_shape CHECK (
  array_position("changedFields",NULL) IS NULL AND (
    (action='CREATED' AND "previousVersion" IS NULL AND "nextVersion"=1 AND reason IS NULL
      AND "changedFields"=ARRAY['name','sortOrder']::text[])
    OR (action='UPDATED' AND "previousVersion" IS NOT NULL AND "previousVersion">=1 AND "nextVersion"="previousVersion"+1
      AND reason IS NULL AND "changedFields" IN
        (ARRAY['name']::text[],ARRAY['sortOrder']::text[],ARRAY['name','sortOrder']::text[]))
    OR (action IN ('DEACTIVATED','REACTIVATED') AND "previousVersion" IS NOT NULL AND "previousVersion">=1
      AND "nextVersion"="previousVersion"+1 AND "changedFields"=ARRAY['status']::text[]
      AND reason IS NOT NULL AND char_length(reason)>0 AND reason=app.building_trim(reason)
      AND reason !~ U&'[\0001-\0008\000B\000C\000E-\001F\007F-\009F]')
    OR (action='INITIALIZED' AND source='SYSTEM_MIGRATION' AND "previousVersion" IS NULL
      AND "nextVersion">=1 AND "changedFields"=ARRAY['status']::text[] AND reason IS NOT NULL)
  )
);
ALTER TABLE app.floor_events ADD CONSTRAINT floor_events_source CHECK (
  (source='USER' AND "actorUserId" IS NOT NULL AND "migrationKey" IS NULL AND action<>'INITIALIZED')
  OR (source='SYSTEM_MIGRATION' AND "actorUserId" IS NULL
    AND "migrationKey" IS NOT NULL AND "migrationKey"='UI03_RESOURCE_STATE_V1' AND action='INITIALIZED')
);
ALTER TABLE app.space_events ADD CONSTRAINT space_events_source CHECK (
  (source='USER' AND "actorUserId" IS NOT NULL AND "migrationKey" IS NULL)
  OR (source='SYSTEM_MIGRATION' AND "actorUserId" IS NULL
    AND "migrationKey" IS NOT NULL AND "migrationKey"='UI03_RESOURCE_STATE_V1' AND action='DEACTIVATED')
);
ALTER TABLE app.floor_events ADD CONSTRAINT floor_events_operation CHECK (
  ("operationId" IS NULL AND cause IS NULL)
  OR ("operationId" IS NOT NULL AND cause IS NOT NULL
    AND cause IN ('DIRECT','BUILDING_DEACTIVATION','FLOOR_DEACTIVATION','BULK_ACTIVATION'))
);
ALTER TABLE app.space_events ADD CONSTRAINT space_events_operation CHECK (
  ("operationId" IS NULL AND cause IS NULL)
  OR ("operationId" IS NOT NULL AND cause IS NOT NULL
    AND cause IN ('DIRECT','BUILDING_DEACTIVATION','FLOOR_DEACTIVATION','BULK_ACTIVATION'))
);

-- The old floor trigger ignores the newly added attribute: preserve its
-- existing version/timestamps while initializing this new state from parent.
UPDATE app.floors f SET status='INACTIVE'
  FROM app.buildings b WHERE b.id=f."buildingId" AND b.status='INACTIVE';
INSERT INTO app.floor_events(id,"floorId",action,"previousVersion","nextVersion","changedFields",reason,source,"migrationKey")
  SELECT gen_random_uuid(),id,'INITIALIZED',NULL,version,ARRAY['status']::text[],
    'UI03 initial floor status derived from parent: '||status,'SYSTEM_MIGRATION','UI03_RESOURCE_STATE_V1'
  FROM app.floors;

-- Only the formerly permitted active spaces under inactive buildings change.
-- protect_space generates the single epoch increase; no existing event rewrite.
WITH changed AS (
  UPDATE app.spaces s SET status='INACTIVE',"updatedAt"=clock_timestamp()
  FROM app.floors f JOIN app.buildings b ON b.id=f."buildingId"
  WHERE s."floorId"=f.id AND b.status='INACTIVE' AND s.status='ACTIVE'
  RETURNING s.id,s.version
)
INSERT INTO app.space_events(id,"spaceId",action,"previousVersion","nextVersion","changedFields",reason,source,"migrationKey")
  SELECT gen_random_uuid(),id,'DEACTIVATED',version-1,version,ARRAY['status']::text[],
    'UI03 legacy active space reconciled with inactive building','SYSTEM_MIGRATION','UI03_RESOURCE_STATE_V1'
  FROM changed;

CREATE OR REPLACE FUNCTION app.protect_floor() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.version IS DISTINCT FROM 1 OR NEW.status IS DISTINCT FROM 'ACTIVE' THEN
      RAISE EXCEPTION 'Initial floor must be active version one';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW."buildingId" IS DISTINCT FROM OLD."buildingId"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'Floor identity and version are protected';
    END IF;
    IF (NEW.name,NEW."sortOrder",NEW.status) IS DISTINCT FROM (OLD.name,OLD."sortOrder",OLD.status) THEN
      NEW.version := OLD.version+1;
    ELSE
      NEW."updatedAt" := OLD."updatedAt";
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION app.check_resource_parent_state() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
DECLARE building_id UUID; floor_id UUID;
BEGIN
  IF TG_TABLE_NAME='buildings' THEN
    building_id := NEW.id;
  ELSIF TG_TABLE_NAME='floors' THEN
    SELECT "buildingId" INTO building_id FROM app.floors WHERE id=NEW.id;
    IF NOT FOUND THEN RETURN NULL; END IF;
  ELSE
    SELECT "floorId" INTO floor_id FROM app.spaces WHERE id=NEW.id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT "buildingId" INTO building_id FROM app.floors WHERE id=floor_id;
  END IF;
  -- Read the final committed shape, retaining the shared parent serialization
  -- boundary for direct runtime SQL as well as service writes.
  PERFORM id FROM app.buildings WHERE id=building_id FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM id FROM app.floors WHERE "buildingId"=building_id ORDER BY id FOR SHARE;
  IF EXISTS (SELECT 1 FROM app.floors f JOIN app.buildings b ON b.id=f."buildingId"
      WHERE b.id=building_id AND f.status='ACTIVE' AND b.status<>'ACTIVE')
    OR EXISTS (SELECT 1 FROM app.spaces s JOIN app.floors f ON f.id=s."floorId"
      JOIN app.buildings b ON b.id=f."buildingId"
      WHERE b.id=building_id AND s.status='ACTIVE' AND (f.status<>'ACTIVE' OR b.status<>'ACTIVE')) THEN
    RAISE EXCEPTION 'Active resources require active parents' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER buildings_parent_state AFTER INSERT OR UPDATE ON app.buildings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_resource_parent_state();
CREATE CONSTRAINT TRIGGER floors_parent_state AFTER INSERT OR UPDATE ON app.floors
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_resource_parent_state();
CREATE CONSTRAINT TRIGGER spaces_parent_state AFTER INSERT OR UPDATE ON app.spaces
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_resource_parent_state();
REVOKE ALL ON FUNCTION app.check_resource_parent_state() FROM PUBLIC;

GRANT UPDATE(status) ON app.floors TO space_hub_app;
GRANT DELETE ON app.spaces TO space_hub_app;
REVOKE INSERT ON app.floor_events,app.space_events FROM space_hub_app;
GRANT INSERT(id,"floorId","actorUserId",action,"previousVersion","nextVersion","changedFields",reason,"operationId",cause,"createdAt")
  ON app.floor_events TO space_hub_app;
GRANT INSERT(id,"spaceId","actorUserId",action,"previousVersion","nextVersion","changedFields",reason,"operationId",cause,"createdAt")
  ON app.space_events TO space_hub_app;

COMMIT;
