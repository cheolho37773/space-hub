ALTER TABLE app.reservation_participants DROP CONSTRAINT IF EXISTS reservation_participants_kind_check;
ALTER TABLE app.reservation_participants
  ALTER COLUMN "memberId" DROP NOT NULL,
  ADD COLUMN "displayName" VARCHAR(50),
  ADD COLUMN affiliation VARCHAR(50),
  ADD CONSTRAINT reservation_participants_kind_shape CHECK(
    (kind='MEMBER' AND "memberId" IS NOT NULL AND "displayName" IS NULL AND affiliation IS NULL)
    OR (kind='GUEST' AND "memberId" IS NULL AND "displayName" IS NOT NULL)
  );
