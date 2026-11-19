BEGIN;
ALTER TABLE app.sessions ADD COLUMN "mfaFactorVersion" UUID, ADD COLUMN "mfaRecoveryUntil" TIMESTAMPTZ(3);
ALTER TABLE app.sessions ADD CONSTRAINT mfa_session_bounds CHECK ("mfaRecoveryUntil" IS NULL OR ("mfaRecoveryUntil" <= "absoluteExpiresAt" AND "mfaVerifiedAt" IS NULL AND "mfaFactorVersion" IS NULL));
CREATE TABLE app.mfa_factors (
 "userId" UUID PRIMARY KEY REFERENCES app.users(id) ON DELETE RESTRICT,
 state VARCHAR(32) NOT NULL CHECK(state IN ('ACTIVE','RECOVERY_REQUIRED')),
 "factorVersion" UUID NOT NULL,"recoveryGeneration" UUID NOT NULL,
 ciphertext TEXT NOT NULL,nonce VARCHAR(32) NOT NULL,tag VARCHAR(32) NOT NULL,"keyId" VARCHAR(64) NOT NULL,
 "enabledAt" TIMESTAMPTZ(3) NOT NULL,"lastAcceptedStep" INTEGER NOT NULL CHECK("lastAcceptedStep">=0)
);
CREATE TABLE app.mfa_enrollments (
 id UUID PRIMARY KEY,"userId" UUID NOT NULL UNIQUE REFERENCES app.users(id) ON DELETE RESTRICT,
 "sessionHash" VARCHAR(64) NOT NULL CHECK("sessionHash" ~ '^[0-9a-f]{64}$'),"authVersion" INTEGER NOT NULL,
 purpose VARCHAR(16) NOT NULL CHECK(purpose IN ('INITIAL','REPLACE','RECOVERY')),
 ciphertext TEXT NOT NULL,nonce VARCHAR(32) NOT NULL,tag VARCHAR(32) NOT NULL,"keyId" VARCHAR(64) NOT NULL,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL,"consumedAt" TIMESTAMPTZ(3),"cancelledAt" TIMESTAMPTZ(3)
);
CREATE TABLE app.mfa_recovery_codes (
 id UUID PRIMARY KEY,"userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
 "factorVersion" UUID NOT NULL,"recoveryGeneration" UUID NOT NULL,
 "codeHash" VARCHAR(64) NOT NULL UNIQUE CHECK("codeHash" ~ '^[0-9a-f]{64}$'),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"usedAt" TIMESTAMPTZ(3),"revokedAt" TIMESTAMPTZ(3)
);
CREATE INDEX mfa_recovery_codes_user_idx ON app.mfa_recovery_codes("userId");
CREATE TABLE app.offline_mfa_recovery_requests (
 id UUID PRIMARY KEY,"userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
 target VARCHAR(8) NOT NULL CHECK(target IN ('dev','test')),"factorVersion" UUID NOT NULL,
 "preparedAuthVersion" INTEGER NOT NULL,"approvedAuthVersion" INTEGER,
 "grantHash" VARCHAR(64) NOT NULL UNIQUE CHECK("grantHash" ~ '^[0-9a-f]{64}$'),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"expiresAt" TIMESTAMPTZ(3) NOT NULL,
 "approvedAt" TIMESTAMPTZ(3),"usedAt" TIMESTAMPTZ(3),
 "actorType" VARCHAR(32) NOT NULL CHECK("actorType"='PROJECT_OWNER'),
 "reasonCode" VARCHAR(64) NOT NULL CHECK("reasonCode"='OWNER_VERIFIED_DEVICE_LOSS'),
 CONSTRAINT offline_mfa_approval_pair CHECK(("approvedAt" IS NULL)=("approvedAuthVersion" IS NULL)),
 CONSTRAINT offline_mfa_used_approved CHECK("usedAt" IS NULL OR "approvedAt" IS NOT NULL)
);
CREATE INDEX offline_mfa_requests_user_idx ON app.offline_mfa_recovery_requests("userId");
CREATE TABLE app.mfa_security_events (
 id UUID PRIMARY KEY,"userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
 kind VARCHAR(40) NOT NULL CHECK(kind IN ('ENROLLMENT_STARTED','ENROLLMENT_CANCELLED','FACTOR_ENROLLED','FACTOR_REPLACED','TOTP_VERIFIED','REAUTHENTICATED','RECOVERY_STARTED','RECOVERY_CODES_ROTATED','OFFLINE_PREPARED','OFFLINE_APPROVED','OFFLINE_USED','MFA_FAILED')),
 "reasonCode" VARCHAR(64) NOT NULL CHECK("reasonCode" IN ('LOCAL_MFA_OPERATION','AUTHENTICATION_FAILED','OWNER_VERIFIED_DEVICE_LOSS')),
 "actorType" VARCHAR(32) NOT NULL CHECK("actorType" IN ('MEMBER','PROJECT_OWNER')),
 "requestId" UUID NOT NULL,"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX mfa_security_events_user_created_idx ON app.mfa_security_events("userId","createdAt");
GRANT SELECT,INSERT,UPDATE ON app.mfa_factors,app.mfa_enrollments,app.mfa_recovery_codes TO space_hub_app;
GRANT SELECT ON app.offline_mfa_recovery_requests TO space_hub_app;
GRANT UPDATE("usedAt") ON app.offline_mfa_recovery_requests TO space_hub_app;
GRANT INSERT ON app.mfa_security_events TO space_hub_app;
GRANT SELECT(id) ON app.mfa_security_events TO space_hub_app;
COMMIT;
