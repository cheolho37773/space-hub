import { Body, Controller, Delete, Get, Inject, Param, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthError } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { OperatingService } from './operating.service.js';

type Path = { buildingId: string; floorId?: string; spaceId?: string; date?: string };
const TARGETS = ['buildings/:buildingId', 'buildings/:buildingId/floors/:floorId', 'buildings/:buildingId/floors/:floorId/spaces/:spaceId'];
const routes = (suffix: string) => TARGETS.map(target => `${target}/${suffix}`);
function noBody(request: Request): void {
  if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
}

@Controller()
export class MemberOperatingController {
  constructor(@Inject(OperatingService) private readonly operating: OperatingService) { }

  @Get(routes('operating-policy'))
  policy(@Req() request: Request, @Param() path: Path, @Query() query: unknown) {
    noBody(request);
    return this.operating.read(request, path, query, false, 'policy');
  }

  @Get(routes('closures'))
  closures(@Req() request: Request, @Param() path: Path, @Query() query: unknown) {
    noBody(request);
    return this.operating.read(request, path, query, false, 'closures');
  }

  @Get(routes('operating-availability'))
  availability(@Req() request: Request, @Param() path: Path, @Query() query: unknown) {
    noBody(request);
    return this.operating.read(request, path, query, false, 'availability');
  }
}

@Controller('admin')
export class AdminOperatingController {
  constructor(@Inject(OperatingService) private readonly operating: OperatingService) { }

  @Get(routes('operating-policy'))
  policy(@Req() request: Request, @Param() path: Path, @Query() query: unknown) {
    noBody(request);
    return this.operating.read(request, path, query, true, 'policy');
  }

  @Get(routes('closures'))
  closures(@Req() request: Request, @Param() path: Path, @Query() query: unknown) {
    noBody(request);
    return this.operating.read(request, path, query, true, 'closures');
  }

  @Get(routes('operating-availability'))
  availability(@Req() request: Request, @Param() path: Path, @Query() query: unknown) {
    noBody(request);
    return this.operating.read(request, path, query, true, 'availability');
  }

  @Put(routes('operating-policy'))
  save(@Req() request: Request, @Param() path: Path, @Query() query: unknown, @Body() body: unknown) {
    reviewObject(query, []);
    return this.operating.write(request, path, body, 'POLICY_UPDATED');
  }

  @Put(routes('closures/:date'))
  closeDate(@Req() request: Request, @Param() path: Path, @Query() query: unknown, @Body() body: unknown) {
    reviewObject(query, []);
    return this.operating.write(request, path, body, 'CLOSURE_ADDED', path.date);
  }

  @Delete(routes('closures/:date'))
  reopenDate(@Req() request: Request, @Param() path: Path, @Query() query: unknown, @Body() body: unknown) {
    reviewObject(query, []);
    return this.operating.write(request, path, body, 'CLOSURE_REMOVED', path.date);
  }
}
