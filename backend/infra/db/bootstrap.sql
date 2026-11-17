-- F02 provisioning only. Executed by the existing local administrator after
-- identity/ownership checks. Passwords are never stored in this SQL file.
CREATE SCHEMA app AUTHORIZATION space_hub_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO space_hub_app;
-- Per-table DML grants belong in the matching Prisma migration. No default
-- grants: the runtime role must not read _prisma_migrations or create objects.
