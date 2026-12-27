ALTER TABLE app.reservations
  ADD COLUMN "cancelledAt" TIMESTAMPTZ(3),
  ADD COLUMN "cancelledById" UUID,
  ADD COLUMN "cancelReason" VARCHAR(200),
  ADD CONSTRAINT "reservations_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES app.users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT reservations_cancel_shape CHECK(
    (status='CANCELLED' AND "cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL)
    OR (status='CONFIRMED' AND "cancelledAt" IS NULL AND "cancelledById" IS NULL AND "cancelReason" IS NULL)
  );
ALTER TABLE app.reservation_changes DROP CONSTRAINT IF EXISTS reservation_changes_action_check;
ALTER TABLE app.reservation_changes ADD CONSTRAINT reservation_changes_action_check CHECK(action IN ('CREATED','UPDATED','CANCELLED'));
ALTER TABLE app.outbox_events DROP CONSTRAINT IF EXISTS outbox_events_kind_check;
ALTER TABLE app.outbox_events ADD CONSTRAINT outbox_events_kind_check CHECK(kind IN ('RESERVATION_CREATED','RESERVATION_UPDATED','RESERVATION_CANCELLED'));
GRANT UPDATE ("spaceId","startAt","endAt",title,description,visibility,status,version,"updatedAt","cancelledAt","cancelledById","cancelReason") ON app.reservations TO space_hub_app;
GRANT DELETE ON app.reservation_participants TO space_hub_app;
