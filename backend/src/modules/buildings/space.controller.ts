import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthError } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { SpaceService } from './space.service.js';
import { DeletionService } from './deletion.service.js';

function read(request: Request, query?: unknown): void {
  if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
  if (query !== undefined) reviewObject(query, [], []);
}

@Controller('amenities')
export class AmenityController {
  constructor(
    @Inject(SpaceService) private readonly spaces: SpaceService) { }
  @Get()
  list(
    @Req() request: Request,
    @Query() query: unknown) {
    read(request, query);
    return this.spaces.amenities(request);
  }
}

@Controller('buildings/:buildingId/floors/:floorId/spaces')
export class MemberSpaceController {
  constructor(
    @Inject(SpaceService) private readonly spaces: SpaceService) { }
  @Get()
  list(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Query() query: unknown
  ) {
    read(request);
    return this.spaces.read(request, b, f, undefined, query, false);
  }
  @Get(':spaceId')
  detail(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Param('spaceId') s: string,
    @Query() query: unknown
  ) {
    read(request, query);
    return this.spaces.read(request, b, f, s, query, false);
  }
}

@Controller('admin/buildings/:buildingId/floors/:floorId/spaces')
export class AdminSpaceController {
  constructor(
    @Inject(SpaceService) private readonly spaces: SpaceService) { }
  @Get()
  list(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Query() query: unknown
  ) {
    read(request);
    return this.spaces.read(request, b, f, undefined, query, true);
  }
  @Get(':spaceId')
  detail(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Param('spaceId') s: string,
    @Query() query: unknown
  ) {
    read(request, query);
    return this.spaces.read(request, b, f, s, query, true);
  }
  @Post()
  @HttpCode(201)
  create(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.spaces.write(request, b, f, undefined, body, 'CREATE');
  }
  @Patch(':spaceId')
  update(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Param('spaceId') s: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.spaces.write(request, b, f, s, body, 'UPDATE');
  }
  @Post(':spaceId/deactivate')
  @HttpCode(200)
  deactivate(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Param('spaceId') s: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.spaces.write(request, b, f, s, body, 'DEACTIVATE');
  }
  @Post(':spaceId/reactivate')
  @HttpCode(200)
  reactivate(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Param('spaceId') s: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    return this.spaces.write(request, b, f, s, body, 'REACTIVATE');
  }
}

@Controller('admin/buildings')
export class DeletionController {
  constructor(
    @Inject(DeletionService) private readonly deletion: DeletionService) { }
  @Get(':id/deletion-preview')
  buildingPreview(
    @Req() request: Request,
    @Param('id') id: string,
    @Query() query: unknown
  ) {
    read(request, query);
    return this.deletion.preview(request, id);
  }
  @Get(':buildingId/floors/:floorId/deletion-preview')
  floorPreview(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Query() query: unknown
  ) {
    read(request, query);
    return this.deletion.preview(request, b, f);
  }
  @Delete(':id')
  @HttpCode(204)
  async buildingDelete(
    @Req() request: Request,
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    await this.deletion.remove(request, id, undefined, body);
  }
  @Delete(':buildingId/floors/:floorId')
  @HttpCode(204)
  async floorDelete(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    await this.deletion.remove(request, b, f, body);
  }

  @Get(':buildingId/floors/:floorId/spaces/:spaceId/deletion-preview')
  spacePreview(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Param('spaceId') s: string,
    @Query() query: unknown
  ) {
    read(request, query);
    return this.deletion.preview(request, b, f, s);
  }

  @Delete(':buildingId/floors/:floorId/spaces/:spaceId')
  @HttpCode(204)
  async spaceDelete(
    @Req() request: Request,
    @Param('buildingId') b: string,
    @Param('floorId') f: string,
    @Param('spaceId') s: string,
    @Query() query: unknown,
    @Body() body: unknown
  ) {
    reviewObject(query, [], []);
    await this.deletion.remove(request, b, f, body, s);
  }
}
