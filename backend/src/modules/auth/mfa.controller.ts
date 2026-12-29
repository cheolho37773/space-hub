import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ReadonlyAdminMfaGuard, FreshAdminMfaGuard } from './auth.guards.js';
import { MfaService } from './mfa.service.js';
@Controller('auth/mfa')
export class MfaController {
  constructor(@Inject(MfaService) private readonly mfa: MfaService) { }
  @Get('status') status(@Req() req: Request) {
    return this.mfa.status(req);
  }
  @Post('enrollment/start') @HttpCode(200) start(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.mfa.start(req, res, body);
  }
  @Post('enrollment/confirm') @HttpCode(200) confirm(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.mfa.confirm(req, res, body);
  }
  @Post('enrollment/cancel') @HttpCode(204) cancel(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.mfa.cancel(req, res, body);
  }
  @Post('verify') @HttpCode(200) verify(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.mfa.verify(req, res, body);
  }
  @Post('reauth') @HttpCode(200) reauth(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.mfa.verify(req, res, body, true);
  }
  @Get('security') @UseGuards(ReadonlyAdminMfaGuard) security(@Req() req: Request) {
    return this.mfa.security(req);
  }
  @Post('recovery-codes/rotate') @HttpCode(200) @UseGuards(FreshAdminMfaGuard) rotate(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.mfa.rotateCodes(req, res, body);
  }
  @Post('recover') @HttpCode(200) recover(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.mfa.recover(req, res, body);
  }
  @Post('recover-offline') @HttpCode(200) offline(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.mfa.recover(req, res, body, true);
  }
}
