import { createMemberAdminFixture, createMemberAdminBrowser } from './f09-qa-fixture.mjs';

export const createRoleAdminBrowser = createMemberAdminBrowser;
export const createRoleAdminFixture = () => createMemberAdminFixture({ roleEvents: true });
