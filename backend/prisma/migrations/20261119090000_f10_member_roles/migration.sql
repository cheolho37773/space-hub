BEGIN;

CREATE TABLE app.member_role_events (
  id UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  "actorId" UUID NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  action VARCHAR(16) NOT NULL,
  "previousRole" app."MemberRole" NOT NULL,
  "nextRole" app."MemberRole" NOT NULL,
  "memberStatusAtChange" app."MemberStatus" NOT NULL CHECK ("memberStatusAtChange"='ACTIVE'),
  "previousVersion" INTEGER NOT NULL CHECK ("previousVersion" >= 1),
  "nextVersion" INTEGER NOT NULL CHECK ("nextVersion"="previousVersion"+1),
  reason TEXT NOT NULL CHECK (
    char_length(reason) BETWEEN 1 AND 500
    AND reason ~ '[^[:space:]]'
    AND reason !~ '[\x01-\x09\x0B-\x1F\x7F-\x9F]'
  ),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "requestId" UUID NOT NULL,
  CHECK ("actorId"<>"userId"),
  CONSTRAINT member_role_transition CHECK (
    (action='GRANTED' AND "previousRole"='MEMBER' AND "nextRole"='SUPER_ADMIN') OR
    (action='REVOKED' AND "previousRole"='SUPER_ADMIN' AND "nextRole"='MEMBER')
  ),
  UNIQUE ("userId", "nextVersion")
);

CREATE INDEX member_role_user_time_idx ON app.member_role_events("userId", "createdAt" DESC, id DESC);
GRANT SELECT, INSERT ON app.member_role_events TO space_hub_app;

COMMIT;
