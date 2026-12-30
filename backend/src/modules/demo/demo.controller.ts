import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DemoService } from './demo.service.js';

@Controller('demo')
export class DemoController {
  constructor(@Inject(DemoService) private readonly demo: DemoService) { }

  @Post('enter')
  @HttpCode(200)
  enter(@Req() request: Request, @Res({ passthrough: true }) response: Response, @Body() body: unknown) {
    return this.demo.enter(request, response, body);
  }
}
