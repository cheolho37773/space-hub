BEGIN;
-- Keep all existing kind/status/reason restrictions and accept this one new
-- server-owned local notice reason. Existing rows are validated immediately.
ALTER TABLE app.member_security_events DROP CONSTRAINT member_security_event_reason;
ALTER TABLE app.member_security_events ADD CONSTRAINT member_security_event_reason CHECK (
  (kind = 'MEMBER_CREATED' AND "reasonCode" IN ('SIGNUP_PENDING_APPROVAL', 'DIRECT_SIGNUP_LOCAL_V1') AND "nextStatus" = 'PENDING') OR
  (kind = 'BOOTSTRAP_COMPLETED' AND "reasonCode" = 'OFFLINE_INITIAL_ADMIN' AND "nextStatus" = 'ACTIVE')
);
COMMIT;
