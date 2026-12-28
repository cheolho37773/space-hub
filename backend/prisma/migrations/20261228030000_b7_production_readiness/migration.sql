-- B7 production readiness. Additive or relaxing only, so the previous backend keeps working on the new schema.
-- Production readiness marker, independent of the dev/test marker row 'F02'.
INSERT INTO app.foundation_probe(id,marker) VALUES ('F02-PROD','F02-prod') ON CONFLICT (id) DO NOTHING;

-- Retention job: expired sessions are the only cleanup target the app account could not delete yet.
GRANT DELETE ON app.sessions TO space_hub_app;
-- Signup gate reads the first-administrator state; writes stay with the owner Job.
GRANT SELECT ON app.bootstrap_state TO space_hub_app;

-- First-administrator temporary password: no reset request exists, so it is marked separately.
ALTER TABLE app.password_credentials ADD COLUMN "bootstrapTemporary" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app.password_credentials DROP CONSTRAINT credential_temporary_fields;
ALTER TABLE app.password_credentials ADD CONSTRAINT credential_temporary_fields CHECK (
  (NOT "mustChangePassword" AND "temporaryExpiresAt" IS NULL AND "resetRequestId" IS NULL AND NOT "bootstrapTemporary") OR
  ("mustChangePassword" AND "temporaryExpiresAt" IS NOT NULL AND (("resetRequestId" IS NOT NULL) <> "bootstrapTemporary"))
);
CREATE OR REPLACE FUNCTION app.protect_temporary_credential() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF current_user='space_hub_app' AND NEW."passwordHash" IS NOT DISTINCT FROM OLD."passwordHash"
    AND ROW(NEW."mustChangePassword",NEW."temporaryExpiresAt",NEW."resetRequestId",NEW."bootstrapTemporary") IS DISTINCT FROM
      ROW(OLD."mustChangePassword",OLD."temporaryExpiresAt",OLD."resetRequestId",OLD."bootstrapTemporary") THEN
    RAISE EXCEPTION 'Temporary credential metadata requires a new password hash';
  END IF;
  RETURN NEW;
END $$;

-- Offline MFA recovery requests may target production.
ALTER TABLE app.offline_mfa_recovery_requests DROP CONSTRAINT offline_mfa_recovery_requests_target_check;
ALTER TABLE app.offline_mfa_recovery_requests ADD CONSTRAINT offline_mfa_recovery_requests_target_check CHECK (target IN ('dev','test','prod'));

-- S3 photo storage: PUT is attempted once per object id, after this timestamp is committed.
ALTER TABLE app.photo_storage_objects ADD COLUMN "publishStartedAt" TIMESTAMPTZ(3);
GRANT UPDATE("publishStartedAt") ON app.photo_storage_objects TO space_hub_app;

-- A re-issued first-administrator password is audited separately from the original bootstrap.
ALTER TABLE app.member_security_events DROP CONSTRAINT member_security_event_reason;
ALTER TABLE app.member_security_events ADD CONSTRAINT member_security_event_reason CHECK (
  (kind = 'MEMBER_CREATED' AND "reasonCode" IN ('SIGNUP_PENDING_APPROVAL', 'DIRECT_SIGNUP_LOCAL_V1') AND "nextStatus" = 'PENDING') OR
  (kind = 'BOOTSTRAP_COMPLETED' AND "reasonCode" IN ('OFFLINE_INITIAL_ADMIN', 'OFFLINE_INITIAL_ADMIN_REISSUE') AND "nextStatus" = 'ACTIVE')
);
