import { ParticipantSearchController, ParticipantSearchService } from './modules/reservations/participant-search.service.js';
import { ReservationDetailController, ReservationDetailService } from './modules/reservations/reservation-detail.service.js';
import { MyReservationsController, MyReservationsService } from './modules/reservations/my-reservations.service.js';
import { ReservationController, ReservationService } from './modules/reservations/reservation.service.js';
import { AdminReservationController, AdminReservationService } from './modules/reservations/admin-reservation.service.js';
import { SpaceBlockController, SpaceBlockService } from './modules/reservations/space-block.service.js';
import { ReservationEditController, ReservationEditService } from './modules/reservations/reservation-edit.service.js';
import { TimetableController, TimetableService } from './modules/reservations/timetable.service.js';
import { DiscoveryController, DiscoveryService } from './modules/buildings/discovery.service.js';
import { AdminPhotoController, MemberPhotoController, PhotoUploadGuard, PhotoMultipartInterceptor } from './modules/buildings/photo.controller.js';
import { PhotoService } from './modules/buildings/photo.service.js';
import { S3PhotoStorageService, S3PhotoObjectStore } from './modules/buildings/photo-s3-storage.service.js';
import { PhotoStorageService, PHOTO_CONFIG, DISABLED_PHOTOS, type PhotoConfig } from './modules/buildings/photo-storage.service.js';
import { AccountService } from './modules/auth/account.service.js';
import { BuildingService } from './modules/buildings/building.service.js';
import { SpaceService } from './modules/buildings/space.service.js';
import { ActivationService } from './modules/buildings/activation.service.js';
import { ActivationController } from './modules/buildings/activation.controller.js';
import { DeletionService } from './modules/buildings/deletion.service.js';
import { AmenityController, MemberSpaceController, AdminSpaceController, DeletionController } from './modules/buildings/space.controller.js';
import { AdminBuildingController, MemberBuildingController } from './modules/buildings/building.controller.js';
import { AccountController } from './modules/auth/account.controller.js';
import { LoginMethodService } from './modules/auth/login-method.service.js';
import { LoginMethodController } from './modules/auth/login-method.controller.js';
import { GoogleAuthController } from './modules/auth/google.controller.js';
import { GoogleAuthService } from './modules/auth/google.service.js';
import { GoogleOidcProvider, GOOGLE_CONFIG, type GoogleConfig } from './modules/auth/google-provider.js';
import { loadGoogleSettings } from '../scripts/google-settings.mjs';
import { loadSlackSettings } from '../scripts/slack-settings.mjs';
import { SLACK_CLIENT, SLACK_CONFIG, type SlackConfig } from './modules/slack/slack-config.js';
import { HttpSlackClient } from './modules/slack/slack-client.js';
import { SlackWorkspaceService } from './modules/slack/slack-workspace.service.js';
import { NotificationSettingsService } from './modules/slack/notification-settings.service.js';
import { SlackLinkService } from './modules/slack/slack-link.service.js';
import { AccountSlackController, AdminNotificationSettingsController, AdminSlackController } from './modules/slack/slack.controller.js';
import { DEFAULT_NOTIFICATION_WORKER, NOTIFICATION_WORKER, NotificationDeliveryService, type NotificationWorkerConfig } from './modules/notifications/notification-delivery.service.js';
import { DeliverySummaryController, DeliverySummaryService } from './modules/notifications/delivery-summary.service.js';
import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DemoController } from './modules/demo/demo.controller.js';
import { DemoRouteGuard } from './modules/demo/demo.guard.js';
import { DemoPhotoStorageService } from './modules/demo/demo-photo-storage.service.js';
import { DemoService } from './modules/demo/demo.service.js';
import { APP_CONFIG, isDemo, type RuntimeConfig } from './common/config/runtime.js';
import { RetentionCleanupService, RETENTION_CLEANUP_ENABLED } from './modules/maintenance/retention-cleanup.service.js';
import { PrismaService } from './common/prisma/prisma.service.js';
import { MembersService } from './modules/members/members.service.js';
import { PasswordCredentialsService } from './modules/auth/password-credentials.service.js';
import { HealthController } from './modules/health/health.controller.js';
import { OperatingService } from './modules/buildings/operating.service.js';
import { MemberOperatingController, AdminOperatingController } from './modules/buildings/operating.controller.js';

import { AUTH_CONFIG, type AuthConfig } from './modules/auth/auth-security.js';
import { AuthService } from './modules/auth/auth.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { SignupService } from './modules/auth/signup.service.js';
import { SessionGuard, ActiveMemberGuard, AdminMfaGuard, FreshAdminMfaGuard, ReadonlyAdminMfaGuard } from './modules/auth/auth.guards.js';
import { loadAuthSettings } from '../scripts/auth-settings.mjs';
import { loadMfaSettings } from '../scripts/mfa-settings.mjs';
import { MFA_CONFIG, type MfaConfig } from './modules/auth/mfa-crypto.js';
import { MfaService } from './modules/auth/mfa.service.js';
import { MfaController } from './modules/auth/mfa.controller.js';
import { MembershipReviewService } from './modules/membership-review/review.service.js';
import { ReviewThrottleService } from './modules/membership-review/review-throttle.service.js';
import { AdminMembershipReviewController, SelfMembershipReviewController } from './modules/membership-review/review.controller.js';
import { MemberAdministrationController } from './modules/member-administration/member-admin.controller.js';
import { MemberAdministrationService } from './modules/member-administration/member-admin.service.js';
import { MemberAdminThrottleService } from './modules/member-administration/member-admin-throttle.service.js';
import { MemberRoleController } from './modules/member-administration/member-role.controller.js';
import { MemberRoleService } from './modules/member-administration/member-role.service.js';
import { AdminPasswordResetController, PasswordController } from './modules/auth/password-reset.controller.js';
import { PasswordResetService } from './modules/auth/password-reset.service.js';
import { PasswordChangeService } from './modules/auth/password-change.service.js';
import { PasswordResetThrottleService } from './modules/auth/password-reset-throttle.service.js';

@Module({})
export class AppModule {
  static register(config: RuntimeConfig, authConfig: AuthConfig = loadAuthSettings(config.target) as AuthConfig, mfaConfig: MfaConfig = loadMfaSettings(config.target) as MfaConfig, googleConfig: GoogleConfig = loadGoogleSettings(config.target) as GoogleConfig, photoConfig: PhotoConfig = DISABLED_PHOTOS, slackConfig: SlackConfig = loadSlackSettings(config.target) as SlackConfig, notificationWorker: NotificationWorkerConfig = DEFAULT_NOTIFICATION_WORKER, retentionCleanup = false): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        ...(isDemo(config) ? [DemoController] : []),
        AdminSlackController,
        DeliverySummaryController,
        AdminNotificationSettingsController,
        AccountSlackController,
        ReservationController,
        ReservationEditController,
        AdminReservationController,
        SpaceBlockController,
        ParticipantSearchController,
        ReservationDetailController,
        MyReservationsController,
        TimetableController,
        DiscoveryController,
        MemberOperatingController,
        AdminOperatingController,
        AdminPhotoController,
        MemberPhotoController,
        AmenityController,
        MemberSpaceController,
        AdminSpaceController,
        DeletionController,
        ActivationController,
        AdminBuildingController,
        MemberBuildingController,
        AccountController,
        LoginMethodController,
        GoogleAuthController,
        HealthController,
        AuthController,
        MfaController,
        AdminMembershipReviewController,
        SelfMembershipReviewController,
        MemberAdministrationController,
        MemberRoleController,
        PasswordController,
        AdminPasswordResetController
      ],
      providers: [
        // The guard blocks every route that is not cleared for guests. Neither provider exists in the live service.
        ...(isDemo(config) ? [DemoService, { provide: APP_GUARD, useClass: DemoRouteGuard }] : []),
        { provide: SLACK_CONFIG, useValue: slackConfig },
        { provide: SLACK_CLIENT, useFactory: (cfg: SlackConfig) => new HttpSlackClient(cfg), inject: [SLACK_CONFIG] },
        SlackWorkspaceService,
        NotificationSettingsService,
        SlackLinkService,
        { provide: NOTIFICATION_WORKER, useValue: notificationWorker },
        NotificationDeliveryService,
        DeliverySummaryService,
        ReservationService,
        ReservationEditService,
        AdminReservationService,
        SpaceBlockService,
        ParticipantSearchService,
        ReservationDetailService,
        MyReservationsService,
        TimetableService,
        DiscoveryService,
        OperatingService,
        PhotoService,
        {
          provide: PhotoStorageService,
          inject: [PrismaService, PHOTO_CONFIG],
          useFactory: (db: PrismaService, photos: PhotoConfig) => isDemo(config)
            ? new DemoPhotoStorageService(db)
            : photos.enabled && photos.target === 'prod'
              ? new S3PhotoStorageService(db, photos, new S3PhotoObjectStore(photos.s3))
              : new PhotoStorageService(db, photos)
        },
        PhotoUploadGuard,
        PhotoMultipartInterceptor,
        { provide: PHOTO_CONFIG, useValue: photoConfig },
        { provide: RETENTION_CLEANUP_ENABLED, useValue: retentionCleanup },
        RetentionCleanupService,
        SpaceService,
        DeletionService,
        ActivationService,
        BuildingService,
        { provide: GOOGLE_CONFIG, useValue: googleConfig },
        AccountService,
        LoginMethodService,
        GoogleAuthService,
        GoogleOidcProvider,
        PasswordResetService,
        PasswordChangeService,
        PasswordResetThrottleService,
        MemberRoleService,
        MemberAdministrationService,
        MemberAdminThrottleService,
        MembershipReviewService,
        ReviewThrottleService,
        { provide: MFA_CONFIG, useValue: mfaConfig },
        MfaService,
        FreshAdminMfaGuard,
        ReadonlyAdminMfaGuard,
        { provide: AUTH_CONFIG, useValue: authConfig },
        AuthService,
        SignupService,
        SessionGuard,
        ActiveMemberGuard,
        AdminMfaGuard,
        { provide: APP_CONFIG, useValue: config },
        PrismaService,
        MembersService,
        PasswordCredentialsService
      ],
      exports: [
        AuthService,
        SignupService,
        SessionGuard,
        ActiveMemberGuard,
        AdminMfaGuard,
        FreshAdminMfaGuard,
        ReadonlyAdminMfaGuard,
        PrismaService,
        MembersService,
        PasswordCredentialsService
      ]
    };
  }
}
