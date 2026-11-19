import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { FreshAdminMfaGuard, ReadonlyAdminMfaGuard } from '../auth/auth.guards.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { MemberAdministrationService } from './member-admin.service.js';

@Controller('admin/members')
export class MemberAdministrationController {
  constructor(@Inject(MemberAdministrationService) private readonly members: MemberAdministrationService) {}

  @Post('search')
  @HttpCode(200)
  @UseGuards(ReadonlyAdminMfaGuard)
  search(@Req() request: Request, @Query() query: unknown, @Body() body: unknown) {
    reviewObject(query, [], []);
    return this.members.search(request, body);
  }

  @Get(':id')
  @UseGuards(ReadonlyAdminMfaGuard)
  detail(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    reviewObject(query, [], []);
    return this.members.detail(request, id);
  }

  @Get(':id/status-history')
  @UseGuards(ReadonlyAdminMfaGuard)
  history(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    return this.members.history(request, id, query);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @UseGuards(FreshAdminMfaGuard)
  suspend(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.members.changeStatus(request, response, id, body, false);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @UseGuards(FreshAdminMfaGuard)
  reactivate(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.members.changeStatus(request, response, id, body, true);
  }
}
