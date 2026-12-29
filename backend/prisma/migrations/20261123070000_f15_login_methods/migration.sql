BEGIN;
GRANT DELETE ON app.provider_identities,app.password_credentials TO space_hub_app;
CREATE FUNCTION app.invalidate_provider_auth() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $$
BEGIN
  UPDATE app.users SET "authVersion"="authVersion"+1 WHERE id=COALESCE(NEW."userId",OLD."userId");
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.invalidate_provider_auth() FROM PUBLIC;
CREATE TRIGGER providers_auth_changed AFTER INSERT OR DELETE ON app.provider_identities
FOR EACH ROW EXECUTE FUNCTION app.invalidate_provider_auth();
CREATE TABLE app.login_method_operations (
  id UUID PRIMARY KEY, "tokenHash" VARCHAR(64) NOT NULL UNIQUE CHECK("tokenHash" ~ '^[0-9a-f]{64}$'),
  "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  "sessionHash" VARCHAR(64) NOT NULL CHECK("sessionHash" ~ '^[0-9a-f]{64}$'),
  "authVersion" INTEGER NOT NULL CHECK("authVersion">=0),
  "bindingHash" VARCHAR(64) NOT NULL CHECK("bindingHash" ~ '^[0-9a-f]{64}$'),
  generation INTEGER NOT NULL CHECK(generation>=1),
  operation VARCHAR(20) NOT NULL CHECK(operation IN ('GOOGLE_LINK','GOOGLE_UNLINK','PASSWORD_ADD','PASSWORD_REMOVE')),
  "passwordUntil" TIMESTAMPTZ(3), "googleUntil" TIMESTAMPTZ(3), "sealedClaims" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CHECK("expiresAt">"createdAt" AND "expiresAt"<="createdAt"+interval '10 minutes'),
  CHECK("passwordUntil" IS NULL OR ("passwordUntil">"createdAt" AND "passwordUntil"<="expiresAt")),
  CHECK(("googleUntil" IS NULL AND "sealedClaims" IS NULL) OR
    ("googleUntil" IS NOT NULL AND "sealedClaims" IS NOT NULL AND "googleUntil">"createdAt" AND "googleUntil"<="expiresAt")),
  CHECK(operation<>'PASSWORD_ADD' OR "passwordUntil" IS NULL),
  CHECK(operation<>'GOOGLE_UNLINK' OR "googleUntil" IS NULL)
);
CREATE TABLE app.login_method_flows (
  "stateHash" VARCHAR(64) PRIMARY KEY CHECK("stateHash" ~ '^[0-9a-f]{64}$'),
  "operationId" UUID NOT NULL REFERENCES app.login_method_operations(id) ON DELETE CASCADE,
  purpose VARCHAR(8) NOT NULL CHECK(purpose IN ('LINK','REAUTH')),
  sealed TEXT NOT NULL, phase VARCHAR(16) NOT NULL DEFAULT 'STARTED' CHECK(phase IN ('STARTED','PROCESSING')),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE TABLE app.login_method_events (
  id UUID PRIMARY KEY, "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  operation VARCHAR(20) NOT NULL CHECK(operation IN ('GOOGLE_LINK','GOOGLE_UNLINK','PASSWORD_ADD','PASSWORD_REMOVE')),
  "operationId" UUID NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX login_method_operation_binding ON app.login_method_operations("bindingHash");
CREATE INDEX login_method_operation_expiry ON app.login_method_operations("expiresAt");
CREATE INDEX login_method_flow_expiry ON app.login_method_flows("expiresAt");
CREATE INDEX login_method_event_user_time ON app.login_method_events("userId","createdAt");
GRANT SELECT,INSERT,DELETE ON app.login_method_operations,app.login_method_flows TO space_hub_app;
GRANT UPDATE("passwordUntil","googleUntil","sealedClaims") ON app.login_method_operations TO space_hub_app;
GRANT UPDATE(phase) ON app.login_method_flows TO space_hub_app;
GRANT SELECT,INSERT ON app.login_method_events TO space_hub_app;
COMMIT;
