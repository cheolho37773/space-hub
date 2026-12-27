-- Review fix: the original CHECK let CANCELLED rows with NULL cancelSource pass (UNKNOWN is accepted by CHECK).
-- space_blocks_release_shape only uses IS [NOT] NULL on releasedAt/releasedById, which never yield UNKNOWN, so it stays.
ALTER TABLE app.reservations DROP CONSTRAINT reservations_cancel_source_shape;
ALTER TABLE app.reservations ADD CONSTRAINT reservations_cancel_source_shape CHECK(
  (status='CANCELLED' AND "cancelSource" IS NOT NULL AND "cancelSource" IN ('SELF','ADMIN','BLOCK'))
  OR (status='CONFIRMED' AND "cancelSource" IS NULL)
);
