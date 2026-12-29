-- B5 Slack connection, member links and notification settings. New tables only.
CREATE TABLE app.slack_workspace_state (
  id INTEGER PRIMARY KEY DEFAULT 1,
  status VARCHAR(24) NOT NULL DEFAULT 'NOT_CONFIGURED',
  "teamId" VARCHAR(32),
  "teamName" VARCHAR(100),
  "botUserId" VARCHAR(32),
  "missingScopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  disconnected BOOLEAN NOT NULL DEFAULT false,
  "checkedAt" TIMESTAMPTZ(3),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT slack_workspace_state_single CHECK(id=1),
  CONSTRAINT slack_workspace_state_status CHECK(status IN ('NOT_CONFIGURED','CONNECTED','TOKEN_INVALID','SCOPE_MISSING','WRONG_WORKSPACE','UNREACHABLE'))
);
INSERT INTO app.slack_workspace_state(id) VALUES(1);

CREATE TABLE app.slack_member_links (
  "userId" UUID PRIMARY KEY,
  "slackUserId" VARCHAR(32) NOT NULL,
  "slackTeamId" VARCHAR(32) NOT NULL,
  "linkedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "slack_member_links_userId_fkey" FOREIGN KEY ("userId") REFERENCES app.users(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX "slack_member_links_slackUserId_key" ON app.slack_member_links("slackUserId");

CREATE TABLE app.slack_link_challenges (
  id UUID PRIMARY KEY,
  "userId" UUID NOT NULL,
  "slackUserId" VARCHAR(32) NOT NULL,
  "codeHash" VARCHAR(64) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "slack_link_challenges_userId_fkey" FOREIGN KEY ("userId") REFERENCES app.users(id) ON DELETE CASCADE,
  CONSTRAINT slack_link_challenges_attempts CHECK("failedAttempts" BETWEEN 0 AND 5)
);
CREATE UNIQUE INDEX "slack_link_challenges_userId_key" ON app.slack_link_challenges("userId");

CREATE TABLE app.notification_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  "defaultPublicChannelId" VARCHAR(32),
  "defaultPublicChannelName" VARCHAR(100),
  "defaultPublicChannelExtShared" BOOLEAN NOT NULL DEFAULT false,
  "adminChannelId" VARCHAR(32),
  "adminChannelName" VARCHAR(100),
  "adminChannelExtShared" BOOLEAN NOT NULL DEFAULT false,
  version INTEGER NOT NULL DEFAULT 1,
  "updatedBy" UUID,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT notification_settings_single CHECK(id=1)
);
INSERT INTO app.notification_settings(id) VALUES(1);

CREATE TABLE app.notification_event_rules (
  event VARCHAR(32) PRIMARY KEY,
  dm BOOLEAN NOT NULL,
  "publicChannel" BOOLEAN NOT NULL,
  "adminChannel" BOOLEAN NOT NULL,
  CONSTRAINT notification_event_rules_event CHECK(event IN ('MEMBERSHIP_SUBMITTED','MEMBERSHIP_DECIDED','RESERVATION_CREATED','RESERVATION_CHANGED',
    'PARTICIPANT_ADDED','PARTICIPANT_REMOVED','RESERVATION_CANCELLED','ADMIN_CANCELLED','BLOCK_IMPACT','DELIVERY_FAILED'))
);
INSERT INTO app.notification_event_rules(event,dm,"publicChannel","adminChannel") VALUES
  ('MEMBERSHIP_SUBMITTED',false,false,true),
  ('MEMBERSHIP_DECIDED',true,false,false),
  ('RESERVATION_CREATED',true,false,false),
  ('RESERVATION_CHANGED',true,false,false),
  ('PARTICIPANT_ADDED',true,false,false),
  ('PARTICIPANT_REMOVED',true,false,false),
  ('RESERVATION_CANCELLED',true,false,false),
  ('ADMIN_CANCELLED',true,false,true),
  ('BLOCK_IMPACT',true,false,true),
  ('DELIVERY_FAILED',false,false,false);

CREATE TABLE app.building_slack_channels (
  "buildingId" UUID PRIMARY KEY,
  "channelId" VARCHAR(32) NOT NULL,
  "channelName" VARCHAR(100) NOT NULL,
  "extShared" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "building_slack_channels_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES app.buildings(id) ON DELETE CASCADE
);

CREATE TABLE app.notification_setting_events (
  id UUID PRIMARY KEY,
  "actorUserId" UUID NOT NULL,
  kind VARCHAR(32) NOT NULL,
  before JSONB NOT NULL,
  after JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX notification_setting_events_created_idx ON app.notification_setting_events("createdAt");

CREATE TABLE app.member_notification_prefs (
  "userId" UUID PRIMARY KEY,
  "dmEnabled" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "member_notification_prefs_userId_fkey" FOREIGN KEY ("userId") REFERENCES app.users(id) ON DELETE CASCADE
);

GRANT SELECT,INSERT,UPDATE ON app.slack_workspace_state TO space_hub_app;
GRANT SELECT,INSERT,DELETE ON app.slack_member_links TO space_hub_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON app.slack_link_challenges TO space_hub_app;
GRANT SELECT,INSERT,UPDATE ON app.notification_settings TO space_hub_app;
GRANT SELECT,UPDATE ON app.notification_event_rules TO space_hub_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON app.building_slack_channels TO space_hub_app;
GRANT SELECT,INSERT ON app.notification_setting_events TO space_hub_app;
GRANT SELECT,INSERT,UPDATE ON app.member_notification_prefs TO space_hub_app;
