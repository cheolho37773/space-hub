-- F32 blocks and F33 admin cancellation. Preflight confirmed no existing blocks or cancelled reservations,
-- so new columns are strict; the backfill statements keep the migration safe if rows appear before deploy.
ALTER TABLE app.space_blocks
  ADD COLUMN reason VARCHAR(200),
  ADD COLUMN "groupId" UUID,
  ADD COLUMN "releasedAt" TIMESTAMPTZ(3),
  ADD COLUMN "releasedById" UUID,
  ADD CONSTRAINT "space_blocks_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES app.users(id) ON DELETE RESTRICT;
UPDATE app.space_blocks SET reason='기존 차단', "groupId"=gen_random_uuid() WHERE reason IS NULL;
ALTER TABLE app.space_blocks
  ALTER COLUMN reason SET NOT NULL,
  ALTER COLUMN "groupId" SET NOT NULL,
  ADD CONSTRAINT space_blocks_release_shape CHECK(
    (status='ACTIVE' AND "releasedAt" IS NULL AND "releasedById" IS NULL)
    OR (status='RELEASED' AND "releasedAt" IS NOT NULL AND "releasedById" IS NOT NULL)
  );
CREATE INDEX space_blocks_group_idx ON app.space_blocks("groupId");

ALTER TABLE app.reservations ADD COLUMN "cancelSource" VARCHAR(8);
UPDATE app.reservations SET "cancelSource"='SELF' WHERE status='CANCELLED' AND "cancelSource" IS NULL;
ALTER TABLE app.reservations ADD CONSTRAINT reservations_cancel_source_shape CHECK(
  (status='CANCELLED' AND "cancelSource" IN ('SELF','ADMIN','BLOCK'))
  OR (status='CONFIRMED' AND "cancelSource" IS NULL)
);

CREATE INDEX reservations_organizer_start_idx ON app.reservations("organizerId","startAt");
CREATE INDEX reservation_participants_member_idx ON app.reservation_participants("memberId");

GRANT INSERT ON app.space_blocks TO space_hub_app;
GRANT UPDATE (status,version,"updatedAt","releasedAt","releasedById") ON app.space_blocks TO space_hub_app;
GRANT UPDATE ("cancelSource") ON app.reservations TO space_hub_app;
