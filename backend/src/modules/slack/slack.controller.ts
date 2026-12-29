import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { NotificationSettingsService } from './notification-settings.service.js';
import { SlackLinkService } from './slack-link.service.js';
import { SlackWorkspaceService } from './slack-workspace.service.js';

@Controller('admin/slack')
export class AdminSlackController {
  constructor(@Inject(SlackWorkspaceService) private readonly service: SlackWorkspaceService) { }
  @Get('status')
  status(@Req() request: Request) {
    return this.service.status(request);
  }
  @Post('check')
  @HttpCode(200)
  check(@Req() request: Request) {
    return this.service.check(request);
  }
  @Post('disconnect')
  @HttpCode(200)
  disconnect(@Req() request: Request) {
    return this.service.disconnect(request);
  }
  @Post('reconnect')
  @HttpCode(200)
  reconnect(@Req() request: Request) {
    return this.service.reconnect(request);
  }
  @Post('channels/lookup')
  @HttpCode(200)
  lookup(@Req() request: Request, @Body() body: unknown) {
    return this.service.lookup(request, body);
  }
  @Post('test-message')
  @HttpCode(200)
  testMessage(@Req() request: Request, @Body() body: unknown) {
    return this.service.testMessage(request, body);
  }
}

@Controller('admin/notification-settings')
export class AdminNotificationSettingsController {
  constructor(@Inject(NotificationSettingsService) private readonly service: NotificationSettingsService) { }
  @Get()
  get(@Req() request: Request) {
    return this.service.get(request);
  }
  @Put()
  @HttpCode(200)
  update(@Req() request: Request, @Body() body: unknown) {
    return this.service.update(request, body);
  }
}

@Controller('account')
export class AccountSlackController {
  constructor(@Inject(SlackLinkService) private readonly service: SlackLinkService) { }
  @Get('slack')
  get(@Req() request: Request) {
    return this.service.get(request);
  }
  @Post('slack/link/start')
  @HttpCode(200)
  start(@Req() request: Request, @Body() body: unknown) {
    return this.service.start(request, body);
  }
  @Post('slack/link/confirm')
  @HttpCode(200)
  confirm(@Req() request: Request, @Body() body: unknown) {
    return this.service.confirm(request, body);
  }
  @Delete('slack/link')
  @HttpCode(200)
  unlink(@Req() request: Request) {
    return this.service.unlink(request);
  }
  @Put('notification-prefs')
  @HttpCode(200)
  prefs(@Req() request: Request, @Body() body: unknown) {
    return this.service.prefs(request, body);
  }
}
