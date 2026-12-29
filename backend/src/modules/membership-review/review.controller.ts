import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { FreshAdminMfaGuard, ReadonlyAdminMfaGuard } from '../auth/auth.guards.js';
import { AuthError } from '../auth/auth-security.js';
import { MembershipReviewService } from './review.service.js';
import { reviewObject } from './review-policy.js';

function noBody(request: Request): void {
  if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
}

@Controller('admin/membership-applications')
export class AdminMembershipReviewController {
  constructor(@Inject(MembershipReviewService) private readonly reviews: MembershipReviewService) {}

  @Get()
  @UseGuards(ReadonlyAdminMfaGuard)
  list(@Req() request: Request, @Query() query: unknown) {
    noBody(request);
    return this.reviews.list(request, query);
  }

  @Get(':id')
  @UseGuards(ReadonlyAdminMfaGuard)
  detail(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    noBody(request);
    reviewObject(query, [], []);
    return this.reviews.detail(request, id);
  }

  @Get(':id/history')
  @UseGuards(ReadonlyAdminMfaGuard)
  history(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    noBody(request);
    return this.reviews.history(request, query, id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @UseGuards(FreshAdminMfaGuard)
  approve(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    return this.reviews.decide(request, response, id, body, false);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @UseGuards(FreshAdminMfaGuard)
  reject(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    return this.reviews.decide(request, response, id, body, true);
  }
}

@Controller('membership/application')
export class SelfMembershipReviewController {
  constructor(@Inject(MembershipReviewService) private readonly reviews: MembershipReviewService) {}

  @Get()
  current(@Req() request: Request, @Query() query: unknown) {
    noBody(request);
    reviewObject(query, [], []);
    return this.reviews.current(request);
  }

  @Get('history')
  history(@Req() request: Request, @Query() query: unknown) {
    noBody(request);
    return this.reviews.history(request, query);
  }

  @Post('resubmit')
  @HttpCode(200)
  resubmit(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown
  ) {
    return this.reviews.resubmit(request, response, body);
  }
}
