-- B6 notification delivery. Extends outbox_events and adds notification_deliveries.
-- Already queued PENDING rows are marked SKIPPED (never deleted) so past reservations are not announced after release.
ALTER TABLE app.outbox_events DROP CONSTRAINT outbox_events_state_check;
ALTER TABLE app.outbox_events ADD CONSTRAINT outbox_events_state_check CHECK(state IN ('PENDING','EXPANDED','SKIPPED'));
UPDATE app.outbox_events SET state='SKIPPED' WHERE state='PENDING';

ALTER TABLE app.outbox_events DROP CONSTRAINT outbox_events_kind_check;
ALTER TABLE app.outbox_events ADD CONSTRAINT outbox_events_kind_check
  CHECK(kind IN ('RESERVATION_CREATED','RESERVATION_UPDATED','RESERVATION_CANCELLED','MEMBERSHIP_SUBMITTED','MEMBERSHIP_DECIDED'));

ALTER TABLE app.outbox_events ALTER COLUMN "reservationId" DROP NOT NULL;
ALTER TABLE app.outbox_events
  ADD COLUMN "reviewId" UUID,
  ADD COLUMN "addedMemberIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  ADD COLUMN "removedMemberIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  ADD COLUMN "notifyChanged" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "batchId" UUID;
ALTER TABLE app.outbox_events ADD CONSTRAINT "outbox_events_reviewId_fkey"
  FOREIGN KEY ("reviewId") REFERENCES app.membership_reviews(id) ON DELETE CASCADE;
ALTER TABLE app.outbox_events ADD CONSTRAINT outbox_events_subject_check
  CHECK((("reservationId" IS NULL)<>("reviewId" IS NULL)) AND ((kind LIKE 'MEMBERSHIP\_%')=("reviewId" IS NOT NULL)));
CREATE UNIQUE INDEX "outbox_events_reviewId_version_kind_key" ON app.outbox_events("reviewId",version,kind);
CREATE INDEX outbox_events_state_created_idx ON app.outbox_events(state,"createdAt");

CREATE TABLE app.notification_deliveries (
  id UUID PRIMARY KEY,
  "eventId" UUID NOT NULL,
  event VARCHAR(32) NOT NULL,
  route VARCHAR(8) NOT NULL,
  "recipientUserId" UUID,
  "channelId" VARCHAR(32),
  "dedupeKey" VARCHAR(160) NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" TIMESTAMPTZ(3),
  "reasonCode" VARCHAR(24),
  "sentAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_deliveries_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES app.outbox_events(id) ON DELETE CASCADE,
  CONSTRAINT "notification_deliveries_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES app.users(id) ON DELETE CASCADE,
  CONSTRAINT notification_deliveries_event_check CHECK(event IN ('MEMBERSHIP_SUBMITTED','MEMBERSHIP_DECIDED','RESERVATION_CREATED','RESERVATION_CHANGED',
    'PARTICIPANT_ADDED','PARTICIPANT_REMOVED','RESERVATION_CANCELLED','ADMIN_CANCELLED','BLOCK_IMPACT','DELIVERY_FAILED')),
  CONSTRAINT notification_deliveries_route_check CHECK(route IN ('DM','PUBLIC','ADMIN')),
  CONSTRAINT notification_deliveries_target_check CHECK((route='DM')=("recipientUserId" IS NOT NULL) AND (route<>'DM')=("channelId" IS NOT NULL)),
  CONSTRAINT notification_deliveries_state_check CHECK(state IN ('PENDING','PROCESSING','RETRY_WAIT','SENT','FAILED','SKIPPED')),
  CONSTRAINT notification_deliveries_attempts_check CHECK(attempts BETWEEN 0 AND 5)
);
CREATE UNIQUE INDEX "notification_deliveries_dedupeKey_key" ON app.notification_deliveries("dedupeKey");
CREATE INDEX notification_deliveries_due_idx ON app.notification_deliveries(state,"nextAttemptAt");
CREATE INDEX notification_deliveries_created_idx ON app.notification_deliveries("createdAt");
CREATE INDEX notification_deliveries_event_idx ON app.notification_deliveries("eventId");

REVOKE ALL ON app.notification_deliveries FROM PUBLIC,space_hub_app;
GRANT SELECT,INSERT ON app.notification_deliveries TO space_hub_app;
GRANT UPDATE (state,attempts,"nextAttemptAt","leaseUntil","reasonCode","sentAt") ON app.notification_deliveries TO space_hub_app;
GRANT UPDATE (state) ON app.outbox_events TO space_hub_app;
GRANT INSERT ON app.outbox_events TO space_hub_app;
