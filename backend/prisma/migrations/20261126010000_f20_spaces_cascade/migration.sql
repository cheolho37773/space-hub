BEGIN;
ALTER TABLE app.floors DROP CONSTRAINT "floors_buildingId_fkey",
  ADD CONSTRAINT "floors_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES app.buildings(id) ON DELETE CASCADE;
ALTER TABLE app.building_events DROP CONSTRAINT "building_events_buildingId_fkey",
  ADD CONSTRAINT "building_events_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES app.buildings(id) ON DELETE CASCADE;
ALTER TABLE app.floor_events DROP CONSTRAINT "floor_events_floorId_fkey",
  ADD CONSTRAINT "floor_events_floorId_fkey" FOREIGN KEY ("floorId") REFERENCES app.floors(id) ON DELETE CASCADE;
GRANT DELETE ON app.buildings,app.floors TO space_hub_app;

CREATE TABLE app.amenities (
  id UUID PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  "sortOrder" INTEGER NOT NULL CHECK("sortOrder">=0)
);
INSERT INTO app.amenities(id,code,name,"sortOrder") VALUES
  ('10000000-0000-4000-8000-000000000001','MONITOR','모니터',0),
  ('10000000-0000-4000-8000-000000000002','PROJECTOR','프로젝터',1),
  ('10000000-0000-4000-8000-000000000003','WHITEBOARD','화이트보드',2),
  ('10000000-0000-4000-8000-000000000004','VIDEO_CONFERENCE','화상회의',3);

CREATE TABLE app.spaces (
  id UUID PRIMARY KEY,
  "floorId" UUID NOT NULL REFERENCES app.floors(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  "nameKey" VARCHAR(100) COLLATE "C" NOT NULL,
  type VARCHAR(24) NOT NULL CHECK(type IN ('MEETING_ROOM','CONSULTATION_ROOM')),
  capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 1000),
  guide VARCHAR(1000),
  status VARCHAR(8) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  "amenitySet" VARCHAR(147) NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT spaces_name_canonical CHECK(char_length(name)>0 AND name=app.building_name(name)
    AND name !~ U&'[\0001-\001F\007F-\009F]' AND "nameKey"=app.building_name_key(name)),
  CONSTRAINT spaces_guide_plain CHECK(guide IS NULL OR (char_length(guide)>0 AND guide=app.building_trim(guide)
    AND guide !~ U&'[\0001-\0008\000B\000C\000E-\001F\007F-\009F]'))
);
CREATE UNIQUE INDEX spaces_floor_name_key ON app.spaces("floorId","nameKey");
CREATE INDEX spaces_page_idx ON app.spaces("floorId",status,"createdAt",id);
CREATE TABLE app.space_amenities (
  "spaceId" UUID NOT NULL REFERENCES app.spaces(id) ON DELETE CASCADE,
  "amenityId" UUID NOT NULL REFERENCES app.amenities(id) ON DELETE RESTRICT,
  PRIMARY KEY("spaceId","amenityId")
);
CREATE TABLE app.space_events (
  id UUID PRIMARY KEY,
  "spaceId" UUID NOT NULL REFERENCES app.spaces(id) ON DELETE CASCADE,
  "actorUserId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  action VARCHAR(16) NOT NULL,
  "previousVersion" INTEGER,
  "nextVersion" INTEGER NOT NULL,
  "changedFields" TEXT[] NOT NULL,
  reason VARCHAR(500),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT space_events_shape CHECK(array_position("changedFields",NULL) IS NULL AND (
    (action='CREATED' AND "previousVersion" IS NULL AND "nextVersion"=1 AND reason IS NULL
      AND "changedFields"=ARRAY['name','type','capacity','guide','amenities','status']::text[])
    OR (action='UPDATED' AND "previousVersion" IS NOT NULL AND "previousVersion">=1
      AND "nextVersion"="previousVersion"+1 AND cardinality("changedFields") BETWEEN 1 AND 5
      AND "changedFields" = array_remove(ARRAY[
        CASE WHEN 'name'=ANY("changedFields") THEN 'name' END,
        CASE WHEN 'type'=ANY("changedFields") THEN 'type' END,
        CASE WHEN 'capacity'=ANY("changedFields") THEN 'capacity' END,
        CASE WHEN 'guide'=ANY("changedFields") THEN 'guide' END,
        CASE WHEN 'amenities'=ANY("changedFields") THEN 'amenities' END
      ]::text[],NULL) AND reason IS NULL)
    OR (action IN ('DEACTIVATED','REACTIVATED') AND "previousVersion" IS NOT NULL AND "previousVersion">=1
      AND "nextVersion"="previousVersion"+1 AND "changedFields"=ARRAY['status']::text[]
      AND reason IS NOT NULL AND char_length(reason)>0 AND reason=app.building_trim(reason)
      AND reason !~ U&'[\0001-\0008\000B\000C\000E-\001F\007F-\009F]')
  ))
);
CREATE INDEX space_events_page_idx ON app.space_events("spaceId","createdAt",id);

CREATE FUNCTION app.protect_space() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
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
    IF (NEW.name,NEW.type,NEW.capacity,NEW.guide,NEW.status,NEW."amenitySet")
      IS DISTINCT FROM (OLD.name,OLD.type,OLD.capacity,OLD.guide,OLD.status,OLD."amenitySet") THEN
      NEW.version := OLD.version+1;
    ELSE
      NEW."updatedAt" := OLD."updatedAt";
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER spaces_protected BEFORE INSERT OR UPDATE ON app.spaces FOR EACH ROW EXECUTE FUNCTION app.protect_space();
CREATE FUNCTION app.check_space_amenities() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
DECLARE target UUID; targets UUID[]; stored TEXT; actual TEXT;
BEGIN
  IF TG_TABLE_NAME='spaces' THEN
    targets := ARRAY[COALESCE(NEW.id,OLD.id)];
  ELSE
    targets := array_remove(ARRAY[OLD."spaceId",NEW."spaceId"],NULL);
  END IF;
  FOREACH target IN ARRAY targets LOOP
  SELECT "amenitySet" INTO stored FROM app.spaces WHERE id=target;
  IF NOT FOUND THEN CONTINUE; END IF;
  SELECT COALESCE(string_agg("amenityId"::text,',' ORDER BY "amenityId"),'') INTO actual
    FROM app.space_amenities WHERE "spaceId"=target;
  IF stored IS DISTINCT FROM actual THEN
    RAISE EXCEPTION 'Space amenities must match current links' USING ERRCODE='23514';
  END IF;
  END LOOP;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER spaces_amenities_consistent AFTER INSERT OR UPDATE ON app.spaces
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_space_amenities();
CREATE CONSTRAINT TRIGGER links_amenities_consistent AFTER INSERT OR UPDATE OR DELETE ON app.space_amenities
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_space_amenities();
REVOKE ALL ON FUNCTION app.protect_space(),app.check_space_amenities() FROM PUBLIC;
GRANT SELECT ON app.amenities TO space_hub_app;
GRANT SELECT,INSERT ON app.spaces,app.space_events TO space_hub_app;
GRANT UPDATE(name,"nameKey",type,capacity,guide,status,"amenitySet","updatedAt") ON app.spaces TO space_hub_app;
GRANT SELECT,INSERT,DELETE ON app.space_amenities TO space_hub_app;
COMMIT;
