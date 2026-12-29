-- CreateTable
CREATE TABLE "app"."foundation_probe" (
    "id" VARCHAR(64) NOT NULL,
    "marker" VARCHAR(64) NOT NULL,

    CONSTRAINT "foundation_probe_pkey" PRIMARY KEY ("id")
);

-- Runtime DML only. Migration metadata and public objects remain inaccessible.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "app"."foundation_probe" TO "space_hub_app";
