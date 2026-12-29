import { Body, Controller, Get, HttpCode, Inject, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { LoginMethodService } from './login-method.service.js';
import { GoogleAuthService } from './google.service.js';
import { GOOGLE_CONFIG, type GoogleConfig } from './google-provider.js';
import { reviewObject } from '../membership-review/review-policy.js';

@Controller('auth')
export class GoogleAuthController {
  constructor(
    @Inject(GoogleAuthService) private readonly google: GoogleAuthService,
    @Inject(GOOGLE_CONFIG) private readonly config: GoogleConfig,
    @Inject(LoginMethodService) private readonly methods: LoginMethodService
  ) {}
  @Get('providers')
  providers(@Query() query: unknown) {
    reviewObject(query, [], []);
    return { google: { enabled: this.config.enabled } };
  }
  @Post('google/start') @HttpCode(200)
  start(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown, @Query() query: unknown) {
    reviewObject(query, [], []);
    return this.google.start(req, res, body);
  }
  @Get('google/callback')
  async callback(@Req() req: Request, @Res() res: Response) {
    if (await this.methods.ownsCallback(req)) return this.methods.callback(req, res);
    return this.google.callback(req, res);
  }
  @Post('google/finish') @HttpCode(200)
  finish(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown, @Query() query: unknown) {
    reviewObject(query, [], []);
    return this.google.finish(req, res, body);
  }
  @Post('google/signup') @HttpCode(201)
  signup(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown, @Query() query: unknown) {
    reviewObject(query, [], []);
    return this.google.signup(req, res, body);
  }
  @Post('google/cancel') @HttpCode(204)
  cancel(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown, @Query() query: unknown) {
    reviewObject(query, [], []);
    return this.google.cancel(req, res, body);
  }
}
