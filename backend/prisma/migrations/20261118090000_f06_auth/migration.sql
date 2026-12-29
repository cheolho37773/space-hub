BEGIN;
ALTER TABLE app.users ADD COLUMN "authVersion" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE app.sessions (
 id UUID PRIMARY KEY, "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "tokenHash" VARCHAR(64) NOT NULL UNIQUE, "authVersion" INTEGER NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,
 "idleExpiresAt" TIMESTAMPTZ(3) NOT NULL, "absoluteExpiresAt" TIMESTAMPTZ(3) NOT NULL,
 "revokedAt" TIMESTAMPTZ(3), "mfaVerifiedAt" TIMESTAMPTZ(3),
 CONSTRAINT session_time_bounds CHECK ("idleExpiresAt" <= "absoluteExpiresAt" AND "lastSeenAt" <= "idleExpiresAt"),
 CONSTRAINT session_hash CHECK ("tokenHash" ~ '^[0-9a-f]{64}$')
);
CREATE INDEX sessions_user_idx ON app.sessions("userId");
CREATE INDEX sessions_absolute_idx ON app.sessions("absoluteExpiresAt");
CREATE INDEX sessions_idle_idx ON app.sessions("idleExpiresAt");
CREATE TABLE app.auth_throttles (key VARCHAR(64) PRIMARY KEY, count INTEGER NOT NULL CHECK(count>=0), "expiresAt" TIMESTAMPTZ(3) NOT NULL);
CREATE INDEX auth_throttles_expiry_idx ON app.auth_throttles("expiresAt");
CREATE FUNCTION app.invalidate_user_auth() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog,app AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status OR NEW.role IS DISTINCT FROM OLD.role OR NEW.email IS DISTINCT FROM OLD.email THEN NEW."authVersion" := OLD."authVersion" + 1;
 ELSIF NEW."authVersion" < OLD."authVersion" THEN RAISE EXCEPTION 'Authentication version cannot decrease'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER users_auth_changed BEFORE UPDATE ON app.users FOR EACH ROW EXECUTE FUNCTION app.invalidate_user_auth();
CREATE FUNCTION app.invalidate_credential_auth() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,app AS $$
BEGIN
 IF TG_OP='INSERT' OR TG_OP='DELETE' THEN
  UPDATE app.users SET "authVersion"="authVersion"+1 WHERE id=COALESCE(NEW."userId",OLD."userId");
 ELSIF NEW."passwordHash" IS DISTINCT FROM OLD."passwordHash" OR NEW."userId" IS DISTINCT FROM OLD."userId" THEN
  UPDATE app.users SET "authVersion"="authVersion"+1 WHERE id IN (NEW."userId",OLD."userId");
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER credentials_auth_changed AFTER INSERT OR UPDATE OR DELETE ON app.password_credentials FOR EACH ROW EXECUTE FUNCTION app.invalidate_credential_auth();
REVOKE ALL ON FUNCTION app.invalidate_credential_auth(),app.invalidate_user_auth() FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON app.sessions TO space_hub_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON app.auth_throttles TO space_hub_app;
COMMIT;
