import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { FreshAdminMfaGuard, ReadonlyAdminMfaGuard } from './auth.guards.js';
import { AuthError } from './auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { PasswordResetService } from './password-reset.service.js';
import { PasswordChangeService } from './password-change.service.js';

@Controller('auth')
export class PasswordController {
  constructor(
    @Inject(PasswordResetService) private readonly resets: PasswordResetService,
    @Inject(PasswordChangeService) private readonly passwords: PasswordChangeService
  ) {}

  @Post('password-reset-requests')
  @HttpCode(202)
  submit(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.resets.submit(request, response, body);
  }

  @Post('password/change')
  @HttpCode(200)
  change(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.passwords.change(request, response, body);
  }
}

@Controller('admin/password-reset-requests')
export class AdminPasswordResetController {
  constructor(@Inject(PasswordResetService) private readonly resets: PasswordResetService) {}

  @Post('search')
  @HttpCode(200)
  @UseGuards(ReadonlyAdminMfaGuard)
  search(@Req() request: Request, @Query() query: unknown, @Body() body: unknown) {
    reviewObject(query, [], []);
    return this.resets.search(request, body);
  }

  @Get(':id')
  @UseGuards(ReadonlyAdminMfaGuard)
  detail(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Query() query: unknown
  ) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    reviewObject(query, [], []);
    return this.resets.detail(request, id, response);
  }

  @Get(':id/history')
  @UseGuards(ReadonlyAdminMfaGuard)
  history(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    return this.resets.history(request, id, query);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @UseGuards(FreshAdminMfaGuard)
  approve(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.resets.decide(request, response, id, body, 'APPROVE');
  }

  @Post(':id/reject')
  @HttpCode(200)
  @UseGuards(FreshAdminMfaGuard)
  reject(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.resets.decide(request, response, id, body, 'REJECT');
  }

  @Post(':id/reissue')
  @HttpCode(200)
  @UseGuards(FreshAdminMfaGuard)
  reissue(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.resets.decide(request, response, id, body, 'REISSUE');
  }
}
