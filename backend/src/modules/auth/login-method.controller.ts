import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { LoginMethodService } from './login-method.service.js';
import { reviewObject } from '../membership-review/review-policy.js';

@Controller('auth/login-methods')
export class LoginMethodController {
  constructor(
    @Inject(LoginMethodService) private readonly methods: LoginMethodService) { }

  @Get()
  read(
    @Req() request: Request,
    @Query() query: unknown) {
    reviewObject(query, [], []);
    return this.methods.read(request);
  }

  @Get('events')
  events(
    @Req() request: Request,
    @Query() query: unknown) {
    return this.methods.events(request, query);
  }

  @Post('reauthenticate')
  @HttpCode(200)
  reauthenticate(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.methods.reauthenticate(request, response, body);
  }

  @Post('google/start')
  @HttpCode(200)
  start(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.methods.start(request, response, body);
  }

  @Post('google/inspect')
  @HttpCode(200)
  inspect(
    @Req() request: Request,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.methods.inspect(request, body);
  }

  @Post('google/link')
  @HttpCode(200)
  link(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.methods.apply(request, response, body, 'GOOGLE_LINK');
  }

  @Post('google/unlink')
  @HttpCode(200)
  unlink(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.methods.apply(request, response, body, 'GOOGLE_UNLINK');
  }

  @Post('password')
  @HttpCode(200)
  addPassword(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.methods.apply(request, response, body, 'PASSWORD_ADD');
  }

  @Delete('password')
  @HttpCode(200)
  removePassword(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.methods.apply(request, response, body, 'PASSWORD_REMOVE');
  }

  @Post('cancel')
  @HttpCode(200)
  cancel(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.methods.cancel(request, response, body);
  }
}
