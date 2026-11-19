BEGIN;
CREATE TABLE app.membership_reviews (
  id UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  round INTEGER NOT NULL CHECK (round >= 1),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  "snapshotName" VARCHAR(100) NOT NULL CHECK (length(btrim("snapshotName")) > 0),
  "snapshotDepartment" VARCHAR(100),
  source VARCHAR(20) NOT NULL CHECK (source IN ('DIRECT_SIGNUP','RESUBMISSION','LEGACY_IMPORT')),
  "submittedAt" TIMESTAMPTZ(3),
  "importedAt" TIMESTAMPTZ(3),
  "sortAt" TIMESTAMPTZ(3) NOT NULL,
  "reviewerId" UUID REFERENCES app.users(id) ON DELETE RESTRICT,
  "reviewedAt" TIMESTAMPTZ(3),
  "rejectionReason" TEXT,
  "legacyDecisionUnknown" BOOLEAN NOT NULL DEFAULT false,
  UNIQUE ("userId",round),
  UNIQUE (id,"userId",round),
  CONSTRAINT membership_source_fields CHECK (
    (source='LEGACY_IMPORT' AND round=1 AND "submittedAt" IS NULL AND "importedAt" IS NOT NULL AND "sortAt"="importedAt") OR
    (source='DIRECT_SIGNUP' AND round=1 AND "submittedAt" IS NOT NULL AND "importedAt" IS NULL AND "sortAt"="submittedAt" AND NOT "legacyDecisionUnknown") OR
    (source='RESUBMISSION' AND round>=2 AND "submittedAt" IS NOT NULL AND "importedAt" IS NULL AND "sortAt"="submittedAt" AND NOT "legacyDecisionUnknown")
  ),
  CONSTRAINT membership_decision_fields CHECK (
    (status='PENDING' AND version=1 AND "reviewerId" IS NULL AND "reviewedAt" IS NULL AND "rejectionReason" IS NULL AND NOT "legacyDecisionUnknown") OR
    (status='APPROVED' AND version=2 AND "reviewerId" IS NOT NULL AND "reviewerId"<>"userId" AND "reviewedAt" IS NOT NULL AND "rejectionReason" IS NULL AND NOT "legacyDecisionUnknown") OR
    (status='REJECTED' AND version=2 AND "reviewerId" IS NOT NULL AND "reviewerId"<>"userId" AND "reviewedAt" IS NOT NULL AND "rejectionReason" IS NOT NULL AND char_length(btrim("rejectionReason")) BETWEEN 1 AND 500 AND "rejectionReason" ~ '[^[:space:]]' AND "rejectionReason" !~ '[\x01-\x09\x0B-\x1F\x7F-\x9F]' AND NOT "legacyDecisionUnknown") OR
    (status='REJECTED' AND version=1 AND source='LEGACY_IMPORT' AND "legacyDecisionUnknown" AND "reviewerId" IS NULL AND "reviewedAt" IS NULL AND "rejectionReason" IS NULL)
  )
);
CREATE UNIQUE INDEX membership_one_pending_per_user ON app.membership_reviews("userId") WHERE status='PENDING';
CREATE INDEX membership_status_sort_idx ON app.membership_reviews(status,"sortAt" DESC,id DESC);
CREATE TABLE app.membership_review_events (
  id UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  "reviewId" UUID NOT NULL,
  round INTEGER NOT NULL CHECK (round>=1),
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('SUBMITTED','APPROVED','REJECTED','RESUBMITTED','IMPORTED')),
  "previousStatus" app."MemberStatus",
  "nextStatus" app."MemberStatus" NOT NULL,
  "actorId" UUID REFERENCES app.users(id) ON DELETE RESTRICT,
  "requestId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("reviewId","userId",round) REFERENCES app.membership_reviews(id,"userId",round) ON DELETE RESTRICT,
  CONSTRAINT membership_event_transition CHECK (
    (kind='SUBMITTED' AND "previousStatus" IS NULL AND "nextStatus"='PENDING' AND "actorId" IS NULL) OR
    (kind='IMPORTED' AND "previousStatus" IS NULL AND "nextStatus" IN ('PENDING','REJECTED') AND "actorId" IS NULL) OR
    (kind='RESUBMITTED' AND "previousStatus" IS NOT NULL AND "previousStatus"='REJECTED' AND "nextStatus"='PENDING' AND "actorId" IS NOT NULL AND "actorId"="userId") OR
    (kind='APPROVED' AND "previousStatus" IS NOT NULL AND "previousStatus"='PENDING' AND "nextStatus"='ACTIVE' AND "actorId" IS NOT NULL AND "actorId"<>"userId") OR
    (kind='REJECTED' AND "previousStatus" IS NOT NULL AND "previousStatus"='PENDING' AND "nextStatus"='REJECTED' AND "actorId" IS NOT NULL AND "actorId"<>"userId")
  )
);
CREATE INDEX membership_event_user_time_idx ON app.membership_review_events("userId","createdAt");

WITH imported AS (
  INSERT INTO app.membership_reviews (
    id,"userId",round,version,status,"snapshotName","snapshotDepartment",source,"importedAt","sortAt","legacyDecisionUnknown"
  )
  SELECT gen_random_uuid(),id,1,1,status::text,name,department,'LEGACY_IMPORT',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,status='REJECTED'
  FROM app.users WHERE role='MEMBER' AND status IN ('PENDING','REJECTED')
  RETURNING id,"userId",round,status
)
INSERT INTO app.membership_review_events(id,"userId","reviewId",round,kind,"nextStatus","requestId")
SELECT gen_random_uuid(),"userId",id,round,'IMPORTED',status::app."MemberStatus",gen_random_uuid() FROM imported;

CREATE FUNCTION app.protect_membership_review() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
DECLARE
  latest_round INTEGER;
  latest_status VARCHAR(16);
BEGIN
  IF TG_OP='UPDATE' THEN
    IF OLD.status<>'PENDING' OR NEW.status NOT IN ('APPROVED','REJECTED') OR OLD.version<>1 OR NEW.version<>2 THEN
      RAISE EXCEPTION 'Membership decision transition denied';
    END IF;
    IF ROW(NEW.id,NEW."userId",NEW.round,NEW."snapshotName",NEW."snapshotDepartment",NEW.source,NEW."submittedAt",NEW."importedAt",NEW."sortAt",NEW."legacyDecisionUnknown") IS DISTINCT FROM
       ROW(OLD.id,OLD."userId",OLD.round,OLD."snapshotName",OLD."snapshotDepartment",OLD.source,OLD."submittedAt",OLD."importedAt",OLD."sortAt",OLD."legacyDecisionUnknown") THEN
      RAISE EXCEPTION 'Membership snapshot is immutable';
    END IF;
  ELSIF current_user='space_hub_app' THEN
    IF NEW.status<>'PENDING' OR NEW.version<>1 OR NEW.source NOT IN ('DIRECT_SIGNUP','RESUBMISSION') THEN
      RAISE EXCEPTION 'Runtime membership creation denied';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app.users WHERE id=NEW."userId" AND role='MEMBER' AND status='PENDING') THEN
      RAISE EXCEPTION 'Pending membership owner unavailable';
    END IF;
    SELECT round,status INTO latest_round,latest_status FROM app.membership_reviews WHERE "userId"=NEW."userId" ORDER BY round DESC LIMIT 1;
    IF NEW.round<>COALESCE(latest_round,0)+1 OR (NEW.source='DIRECT_SIGNUP' AND latest_round IS NOT NULL) OR (NEW.source='RESUBMISSION' AND (latest_round IS NULL OR latest_status<>'REJECTED')) THEN
      RAISE EXCEPTION 'Membership round transition denied';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.protect_membership_review() FROM PUBLIC;
CREATE TRIGGER membership_review_transition BEFORE INSERT OR UPDATE ON app.membership_reviews FOR EACH ROW EXECUTE FUNCTION app.protect_membership_review();
GRANT SELECT,INSERT ON app.membership_reviews TO space_hub_app;
GRANT UPDATE(status,version,"reviewerId","reviewedAt","rejectionReason") ON app.membership_reviews TO space_hub_app;
GRANT INSERT ON app.membership_review_events TO space_hub_app;
GRANT SELECT(id) ON app.membership_review_events TO space_hub_app;
COMMIT;
