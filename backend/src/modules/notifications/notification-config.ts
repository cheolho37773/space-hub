export const NOTIFICATION_WORKER = Symbol('NOTIFICATION_WORKER');
// eventIds limits the worker to those outbox events (QA isolation on the shared database); null means every event.
export type NotificationWorkerConfig = Readonly<{ eventIds: readonly string[] | null; timer: boolean }>;
export const DEFAULT_NOTIFICATION_WORKER: NotificationWorkerConfig = Object.freeze({ eventIds: null, timer: true });
