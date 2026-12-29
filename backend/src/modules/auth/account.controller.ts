import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountService } from './account.service.js';
import { AuthError } from './auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';

@Controller('auth/account')
export class AccountController {
  constructor(
    @Inject(AccountService) private readonly account: AccountService) { }

  @Get('profile')
  profile(
    @Req() request: Request,
    @Query() query: unknown) {
    reviewObject(query, [], []);
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    return this.account.profile(request);
  }

  @Patch('profile')
  profileUpdate(
    @Req() request: Request,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.account.updateProfile(request, body);
  }

  @Get('sessions')
  sessions(
    @Req() request: Request,
    @Query() query: unknown) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    return this.account.sessions(request, query);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeOne(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    await this.account.revoke(request, response, id, 'ONE');
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  revokeOthers(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.account.revoke(request, response, body, 'OTHERS');
  }

  @Post('sessions/revoke-all')
  @HttpCode(204)
  async revokeAll(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    await this.account.revoke(request, response, body, 'ALL');
  }
}
