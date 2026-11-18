import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth:AuthService) {}
  @Get('session') session(@Req() req:Request,@Res({passthrough:true}) res:Response) { return this.auth.session(req,res); }
  @Get('me') me(@Req() req:Request) { return this.auth.me(req); }
  @Post('login') @HttpCode(200) login(@Req() req:Request,@Res({passthrough:true}) res:Response,@Body() body:unknown) { return this.auth.login(req,res,body); }
  @Post('logout') @HttpCode(204) logout(@Req() req:Request,@Res({passthrough:true}) res:Response) { return this.auth.logout(req,res); }
}
