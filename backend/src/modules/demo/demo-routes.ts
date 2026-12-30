// Every API route is classified for the demo service (B9). A route missing here fails the unit test and is blocked in the demo,
// so a new feature cannot reach guests without a decision.
export type DemoRule = 'ALLOW' | 'BLOCK' | 'SAMPLE_MEMBER';

const operatingTargets = ['buildings/:buildingId', 'buildings/:buildingId/floors/:floorId', 'buildings/:buildingId/floors/:floorId/spaces/:spaceId'];
const operatingRoutes = operatingTargets.flatMap(target => [
  ...['', 'admin/'].flatMap(prefix => ['operating-policy', 'operating-availability', 'closures'].map(name => `GET ${prefix}${target}/${name}`)),
  `PUT admin/${target}/operating-policy`, `PUT admin/${target}/closures/:date`, `DELETE admin/${target}/closures/:date`
]);

const table: Record<DemoRule, string[]> = {
  ALLOW: [
    ...operatingRoutes,
    'POST demo/enter',
    'GET health/live', 'GET health/ready',
    'GET auth/session', 'GET auth/me', 'GET auth/providers', 'POST auth/logout', 'GET auth/mfa/status',
    'GET auth/account/profile', 'PATCH auth/account/profile', 'GET auth/account/sessions',
    'GET membership/application', 'GET membership/application/history',

    'GET buildings', 'GET buildings/:id', 'GET buildings/:buildingId/floors', 'GET buildings/:buildingId/floors/:floorId',
    'GET buildings/:buildingId/floors/:floorId/spaces', 'GET buildings/:buildingId/floors/:floorId/spaces/:spaceId',
    'GET buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos', 'GET buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos/:photoId/content',
    'GET buildings/:buildingId/spaces/search', 'GET buildings/:buildingId/timetable', 'GET amenities',
    'GET me/reservations', 'POST reservation-participants/search', 'POST spaces/:spaceId/reservations',
    'GET reservations/:reservationId', 'PATCH reservations/:reservationId', 'POST reservations/:reservationId/cancel',

    'GET admin/buildings', 'POST admin/buildings', 'GET admin/buildings/:id', 'PATCH admin/buildings/:id', 'DELETE admin/buildings/:id',
    'GET admin/buildings/:id/events', 'GET admin/buildings/:id/deletion-preview',
    'POST admin/buildings/:id/deactivate', 'POST admin/buildings/:id/reactivate',
    'POST admin/buildings/:buildingId/descendants/activation-preview', 'POST admin/buildings/:buildingId/descendants/activate',
    'GET admin/buildings/:buildingId/floors', 'POST admin/buildings/:buildingId/floors',
    'GET admin/buildings/:buildingId/floors/:floorId', 'PATCH admin/buildings/:buildingId/floors/:floorId', 'DELETE admin/buildings/:buildingId/floors/:floorId',
    'GET admin/buildings/:buildingId/floors/:floorId/deletion-preview',
    'POST admin/buildings/:buildingId/floors/:floorId/deactivate', 'POST admin/buildings/:buildingId/floors/:floorId/reactivate',
    'POST admin/buildings/:buildingId/floors/:floorId/descendants/activation-preview', 'POST admin/buildings/:buildingId/floors/:floorId/descendants/activate',
    'GET admin/buildings/:buildingId/floors/:floorId/spaces', 'POST admin/buildings/:buildingId/floors/:floorId/spaces',
    'GET admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId', 'PATCH admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId',
    'DELETE admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId', 'GET admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/deletion-preview',
    'POST admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/deactivate', 'POST admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/reactivate',
    'GET admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos', 'GET admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos/:photoId/content',

    'GET admin/reservations', 'GET admin/reservations/upcoming-count', 'POST admin/reservations/:reservationId/cancel',
    'GET admin/space-blocks', 'POST admin/space-blocks/preview', 'POST admin/space-blocks', 'POST admin/space-blocks/:blockId/release',
    'POST admin/members/search', 'GET admin/members/:id', 'GET admin/members/:id/status-history', 'GET admin/members/:id/role-history',
    'GET admin/membership-applications', 'GET admin/membership-applications/:id', 'GET admin/membership-applications/:id/history',
    'POST admin/membership-applications/:id/approve', 'POST admin/membership-applications/:id/reject'
  ],
  // Allowed for the synthetic sample members only, never for other guests or the sample administrator.
  SAMPLE_MEMBER: ['POST admin/members/:id/suspend', 'POST admin/members/:id/reactivate', 'POST admin/members/:id/role'],
  BLOCK: [
    'POST auth/login', 'POST auth/signup', 'POST auth/password/change', 'POST auth/password-reset-requests',
    'POST auth/google/start', 'GET auth/google/callback', 'POST auth/google/finish', 'POST auth/google/signup', 'POST auth/google/cancel',
    'GET auth/mfa/security', 'POST auth/mfa/enrollment/start', 'POST auth/mfa/enrollment/confirm', 'POST auth/mfa/enrollment/cancel',
    'POST auth/mfa/verify', 'POST auth/mfa/reauth', 'POST auth/mfa/recover', 'POST auth/mfa/recover-offline', 'POST auth/mfa/recovery-codes/rotate',
    'DELETE auth/account/sessions/:id', 'POST auth/account/sessions/revoke-others', 'POST auth/account/sessions/revoke-all',
    'GET auth/login-methods', 'GET auth/login-methods/events', 'POST auth/login-methods/reauthenticate', 'POST auth/login-methods/cancel',
    'POST auth/login-methods/google/start', 'POST auth/login-methods/google/inspect', 'POST auth/login-methods/google/link', 'POST auth/login-methods/google/unlink',
    'POST auth/login-methods/password', 'DELETE auth/login-methods/password',
    'POST membership/application/resubmit',
    'GET account/slack', 'POST account/slack/link/start', 'POST account/slack/link/confirm', 'DELETE account/slack/link', 'PUT account/notification-prefs',
    'GET admin/slack/status', 'GET admin/slack/delivery-summary', 'POST admin/slack/check', 'POST admin/slack/disconnect', 'POST admin/slack/reconnect',
    'POST admin/slack/channels/lookup', 'POST admin/slack/test-message', 'GET admin/notification-settings', 'PUT admin/notification-settings',
    'POST admin/password-reset-requests/search', 'GET admin/password-reset-requests/:id', 'GET admin/password-reset-requests/:id/history',
    'POST admin/password-reset-requests/:id/approve', 'POST admin/password-reset-requests/:id/reissue', 'POST admin/password-reset-requests/:id/reject',
    'POST admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos', 'PUT admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos/order',
    'DELETE admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos/:photoId'
  ]
};

export const DEMO_ROUTES: ReadonlyMap<string, DemoRule> = new Map(
  (Object.entries(table) as [DemoRule, string[]][]).flatMap(([rule, routes]) => routes.map(route => [route, rule] as const))
);
