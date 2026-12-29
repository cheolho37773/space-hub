BEGIN;
ALTER TABLE app.sessions ADD COLUMN "authenticationMethod" VARCHAR(16) NOT NULL DEFAULT 'PASSWORD'
  CHECK ("authenticationMethod" IN ('PASSWORD','GOOGLE'));
CREATE TABLE app.provider_identities (
  id UUID PRIMARY KEY, "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  provider VARCHAR(16) NOT NULL CHECK(provider='GOOGLE'),
  subject VARCHAR(255) NOT NULL CHECK(char_length(subject) BETWEEN 1 AND 255),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(provider,subject), UNIQUE("userId",provider)
);
CREATE TABLE app.auth_browser_contexts (
  "bindingHash" VARCHAR(64) PRIMARY KEY CHECK("bindingHash" ~ '^[0-9a-f]{64}$'),
  generation INTEGER NOT NULL DEFAULT 1 CHECK(generation>=1),
  phase VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK(phase IN ('OPEN','OAUTH','SIGNED_IN')),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE TABLE app.google_auth_flows (
  "stateHash" VARCHAR(64) PRIMARY KEY CHECK("stateHash" ~ '^[0-9a-f]{64}$'),
  "bindingHash" VARCHAR(64) NOT NULL, generation INTEGER NOT NULL CHECK(generation>=1),
  sealed TEXT NOT NULL, phase VARCHAR(16) NOT NULL DEFAULT 'STARTED' CHECK(phase IN ('STARTED','PROCESSING')),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE TABLE app.google_signup_proofs (
  "tokenHash" VARCHAR(64) PRIMARY KEY CHECK("tokenHash" ~ '^[0-9a-f]{64}$'),
  "bindingHash" VARCHAR(64) NOT NULL, generation INTEGER NOT NULL CHECK(generation>=1),
  sealed TEXT NOT NULL, phase VARCHAR(20) NOT NULL DEFAULT 'VERIFIED' CHECK(phase IN ('VERIFIED','REGISTER_PENDING')),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX auth_context_expiry ON app.auth_browser_contexts("expiresAt");
CREATE INDEX google_flow_binding ON app.google_auth_flows("bindingHash");
CREATE INDEX google_flow_expiry ON app.google_auth_flows("expiresAt");
CREATE INDEX google_proof_binding ON app.google_signup_proofs("bindingHash");
CREATE INDEX google_proof_expiry ON app.google_signup_proofs("expiresAt");
GRANT SELECT,INSERT ON app.provider_identities TO space_hub_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON app.auth_browser_contexts,app.google_auth_flows,app.google_signup_proofs TO space_hub_app;
ALTER TABLE app.membership_reviews DROP CONSTRAINT membership_reviews_source_check,
  DROP CONSTRAINT membership_source_fields;
ALTER TABLE app.membership_reviews ADD CONSTRAINT membership_reviews_source_check
  CHECK(source IN ('DIRECT_SIGNUP','GOOGLE_SIGNUP','RESUBMISSION','LEGACY_IMPORT')),
  ADD CONSTRAINT membership_source_fields CHECK (
    (source='LEGACY_IMPORT' AND round=1 AND "submittedAt" IS NULL AND "importedAt" IS NOT NULL AND "sortAt"="importedAt") OR
    (source IN ('DIRECT_SIGNUP','GOOGLE_SIGNUP') AND round=1 AND "submittedAt" IS NOT NULL AND "importedAt" IS NULL AND "sortAt"="submittedAt" AND NOT "legacyDecisionUnknown") OR
    (source='RESUBMISSION' AND round>=2 AND "submittedAt" IS NOT NULL AND "importedAt" IS NULL AND "sortAt"="submittedAt" AND NOT "legacyDecisionUnknown")
  );
CREATE OR REPLACE FUNCTION app.protect_membership_review() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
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
    IF NEW.status<>'PENDING' OR NEW.version<>1 OR NEW.source NOT IN ('DIRECT_SIGNUP','GOOGLE_SIGNUP','RESUBMISSION') THEN
      RAISE EXCEPTION 'Runtime membership creation denied';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app.users WHERE id=NEW."userId" AND role='MEMBER' AND status='PENDING') THEN
      RAISE EXCEPTION 'Pending membership owner unavailable';
    END IF;
    SELECT round,status INTO latest_round,latest_status FROM app.membership_reviews WHERE "userId"=NEW."userId" ORDER BY round DESC LIMIT 1;
    IF NEW.round<>COALESCE(latest_round,0)+1 OR (NEW.source IN ('DIRECT_SIGNUP','GOOGLE_SIGNUP') AND latest_round IS NOT NULL) OR (NEW.source='RESUBMISSION' AND (latest_round IS NULL OR latest_status<>'REJECTED')) THEN
      RAISE EXCEPTION 'Membership round transition denied';
    END IF;
  END IF;
  RETURN NEW;
END $$;
COMMIT;
