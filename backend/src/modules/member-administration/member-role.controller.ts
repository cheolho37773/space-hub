import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { FreshAdminMfaGuard, ReadonlyAdminMfaGuard } from '../auth/auth.guards.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { MemberRoleService } from './member-role.service.js';

@Controller('admin/members')
export class MemberRoleController {
  constructor(@Inject(MemberRoleService) private readonly roles: MemberRoleService) {}

  @Get(':id/role-history')
  @UseGuards(ReadonlyAdminMfaGuard)
  history(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    return this.roles.history(request, id, query);
  }

  @Post(':id/role')
  @HttpCode(200)
  @UseGuards(FreshAdminMfaGuard)
  change(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.roles.change(request, response, id, body);
  }
}
