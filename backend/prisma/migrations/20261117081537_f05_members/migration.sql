BEGIN;
SET LOCAL search_path TO app;

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('MEMBER', 'SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "MemberSecurityEventKind" AS ENUM ('MEMBER_CREATED', 'BOOTSTRAP_COMPLETED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "department" VARCHAR(100),
    "status" "MemberStatus" NOT NULL DEFAULT 'PENDING',
    "role" "MemberRole" NOT NULL DEFAULT 'MEMBER',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_credentials" (
    "userId" UUID NOT NULL,
    "passwordHash" VARCHAR(256) NOT NULL,
    "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_credentials_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "member_security_events" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "actorId" UUID,
    "kind" "MemberSecurityEventKind" NOT NULL,
    "previousStatus" "MemberStatus",
    "nextStatus" "MemberStatus" NOT NULL,
    "reasonCode" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bootstrap_state" (
    "id" VARCHAR(32) NOT NULL,
    "initializedAt" TIMESTAMPTZ(3),
    "initialUserId" UUID,

    CONSTRAINT "bootstrap_state_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "member_security_events_userId_createdAt_idx" ON "member_security_events"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "bootstrap_state_initialUserId_key" ON "bootstrap_state"("initialUserId");

-- AddForeignKey
ALTER TABLE "password_credentials" ADD CONSTRAINT "password_credentials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_security_events" ADD CONSTRAINT "member_security_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_security_events" ADD CONSTRAINT "member_security_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bootstrap_state" ADD CONSTRAINT "bootstrap_state_initialUserId_fkey" FOREIGN KEY ("initialUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Canonical email is also enforced below the application boundary.
ALTER TABLE app.users ADD CONSTRAINT users_email_canonical CHECK (
  email = lower(btrim(email)) AND email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
);
ALTER TABLE app.users ADD CONSTRAINT users_name_nonempty CHECK (length(btrim(name)) > 0);
ALTER TABLE app.member_security_events ADD CONSTRAINT member_security_event_reason CHECK (
  (kind = 'MEMBER_CREATED' AND "reasonCode" = 'SIGNUP_PENDING_APPROVAL' AND "nextStatus" = 'PENDING') OR
  (kind = 'BOOTSTRAP_COMPLETED' AND "reasonCode" = 'OFFLINE_INITIAL_ADMIN' AND "nextStatus" = 'ACTIVE')
);
ALTER TABLE app.bootstrap_state ADD CONSTRAINT bootstrap_singleton CHECK (id = 'INITIAL_ADMIN');
ALTER TABLE app.bootstrap_state ADD CONSTRAINT bootstrap_complete_pair CHECK (("initializedAt" IS NULL) = ("initialUserId" IS NULL));
INSERT INTO app.bootstrap_state(id) VALUES ('INITIAL_ADMIN');

GRANT SELECT, INSERT, UPDATE ON app.users, app.password_credentials TO space_hub_app;
GRANT INSERT ON app.member_security_events TO space_hub_app;
-- Prisma INSERT ... RETURNING needs a narrowly selected id, not event payload.
GRANT SELECT (id) ON app.member_security_events TO space_hub_app;
REVOKE ALL ON app.bootstrap_state FROM space_hub_app;
COMMIT;
