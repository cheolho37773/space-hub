BEGIN;

CREATE TABLE app.password_reset_requests (
  id UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version>=1),
  status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING','ISSUED','REJECTED','COMPLETED','CANCELLED')),
  "credentialAuthVersionSnapshot" INTEGER NOT NULL CHECK ("credentialAuthVersionSnapshot">=0),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMPTZ(3),
  "reviewerId" UUID REFERENCES app.users(id) ON DELETE RESTRICT,
  reason TEXT CHECK (reason IS NULL OR (
    char_length(reason) BETWEEN 1 AND 500 AND reason ~ '[^[:space:]]'
    AND reason !~ '[\x01-\x09\x0B-\x1F\x7F-\x9F]'
  )),
  "issuedAt" TIMESTAMPTZ(3),
  "expiresAt" TIMESTAMPTZ(3),
  UNIQUE (id,"userId"),
  CHECK ("reviewerId" IS NULL OR "reviewerId"<>"userId"),
  CHECK (("issuedAt" IS NULL AND "expiresAt" IS NULL) OR ("issuedAt" IS NOT NULL AND "expiresAt" IS NOT NULL AND "expiresAt"="issuedAt"+interval '30 minutes')),
  CONSTRAINT password_reset_state_fields CHECK (
    (status='PENDING' AND version=1 AND "decidedAt" IS NULL AND "reviewerId" IS NULL AND reason IS NULL AND "issuedAt" IS NULL) OR
    (status='ISSUED' AND version>=2 AND "decidedAt" IS NOT NULL AND "reviewerId" IS NOT NULL AND reason IS NOT NULL AND "issuedAt" IS NOT NULL AND "expiresAt" IS NOT NULL) OR
    (status='REJECTED' AND version>=2 AND "decidedAt" IS NOT NULL AND "reviewerId" IS NOT NULL AND reason IS NOT NULL AND "issuedAt" IS NULL) OR
    (status='COMPLETED' AND version>=3 AND "issuedAt" IS NOT NULL AND "expiresAt" IS NOT NULL) OR
    (status='CANCELLED' AND version>=2)
  )
);
CREATE UNIQUE INDEX password_reset_pending_user ON app.password_reset_requests("userId") WHERE status='PENDING';
CREATE INDEX password_reset_status_time ON app.password_reset_requests(status,"createdAt" DESC,id DESC);

ALTER TABLE app.password_credentials
  ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "temporaryExpiresAt" TIMESTAMPTZ(3),
  ADD COLUMN "resetRequestId" UUID,
  ADD CONSTRAINT credential_temporary_fields CHECK (
    (NOT "mustChangePassword" AND "temporaryExpiresAt" IS NULL AND "resetRequestId" IS NULL) OR
    ("mustChangePassword" AND "temporaryExpiresAt" IS NOT NULL AND "resetRequestId" IS NOT NULL)
  ),
  ADD CONSTRAINT credential_reset_owner FOREIGN KEY ("resetRequestId","userId") REFERENCES app.password_reset_requests(id,"userId") ON DELETE RESTRICT,
  ADD CONSTRAINT credential_reset_unique UNIQUE ("resetRequestId","userId");

CREATE FUNCTION app.protect_password_reset_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.status<>'PENDING' OR NEW.version<>1 THEN
      RAISE EXCEPTION 'Initial password request must be pending';
    END IF;
  ELSE
    IF ROW(NEW.id,NEW."userId",NEW."createdAt") IS DISTINCT FROM ROW(OLD.id,OLD."userId",OLD."createdAt")
      OR NEW.version<>OLD.version+1
      OR NOT ((OLD.status='PENDING' AND NEW.status IN ('ISSUED','REJECTED','CANCELLED'))
        OR (OLD.status='ISSUED' AND NEW.status IN ('ISSUED','COMPLETED','CANCELLED'))) THEN
      RAISE EXCEPTION 'Password request transition denied';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.protect_password_reset_request() FROM PUBLIC;
CREATE TRIGGER password_reset_transition BEFORE INSERT OR UPDATE ON app.password_reset_requests
FOR EACH ROW EXECUTE FUNCTION app.protect_password_reset_request();

CREATE FUNCTION app.protect_temporary_credential() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,app AS $$
BEGIN
  IF current_user='space_hub_app' AND NEW."passwordHash" IS NOT DISTINCT FROM OLD."passwordHash"
    AND ROW(NEW."mustChangePassword",NEW."temporaryExpiresAt",NEW."resetRequestId") IS DISTINCT FROM
      ROW(OLD."mustChangePassword",OLD."temporaryExpiresAt",OLD."resetRequestId") THEN
    RAISE EXCEPTION 'Temporary credential metadata requires a new password hash';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.protect_temporary_credential() FROM PUBLIC;
CREATE TRIGGER temporary_credential_transition BEFORE UPDATE ON app.password_credentials
FOR EACH ROW EXECUTE FUNCTION app.protect_temporary_credential();

CREATE TABLE app.password_reset_events (
  id UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  "resetRequestId" UUID,
  "requestVersion" INTEGER,
  "actorId" UUID REFERENCES app.users(id) ON DELETE RESTRICT,
  action VARCHAR(24) NOT NULL CHECK (action IN ('REQUESTED','APPROVED','REJECTED','REISSUED','CANCELLED','COMPLETED','PASSWORD_CHANGED')),
  "operationId" UUID,
  reason TEXT CHECK (reason IS NULL OR (char_length(reason) BETWEEN 1 AND 500 AND reason ~ '[^[:space:]]' AND reason !~ '[\x01-\x09\x0B-\x1F\x7F-\x9F]')),
  "requestTraceId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("actorId","operationId"),
  FOREIGN KEY ("resetRequestId","userId") REFERENCES app.password_reset_requests(id,"userId") ON DELETE RESTRICT,
  CHECK ((action='PASSWORD_CHANGED' AND "resetRequestId" IS NULL AND "requestVersion" IS NULL)
    OR (action<>'PASSWORD_CHANGED' AND "resetRequestId" IS NOT NULL AND "requestVersion" IS NOT NULL AND "requestVersion">=1)),
  CHECK ((action IN ('APPROVED','REJECTED','REISSUED') AND "actorId" IS NOT NULL AND "actorId"<>"userId" AND "operationId" IS NOT NULL AND reason IS NOT NULL)
    OR (action NOT IN ('APPROVED','REJECTED','REISSUED') AND "operationId" IS NULL))
);
CREATE INDEX password_reset_event_time ON app.password_reset_events("resetRequestId","createdAt" DESC,id DESC);
GRANT SELECT,INSERT ON app.password_reset_requests,app.password_reset_events TO space_hub_app;
GRANT UPDATE(version,status,"credentialAuthVersionSnapshot","decidedAt","reviewerId",reason,"issuedAt","expiresAt") ON app.password_reset_requests TO space_hub_app;

COMMIT;
