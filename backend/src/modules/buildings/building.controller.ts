import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthError } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { BuildingService } from './building.service.js';

function noBody(request: Request): void {
  if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
}

@Controller('buildings')
export class MemberBuildingController {
  constructor(
    @Inject(BuildingService) private readonly buildings: BuildingService) { }

  @Get()
  list(
    @Req() request: Request,
    @Query() query: unknown) {
    noBody(request);
    return this.buildings.list(request, query, false);
  }

  @Get(':id')
  detail(
    @Req() request: Request,
    @Param('id') id: string,
    @Query() query: unknown
  ) {
    noBody(request);
    reviewObject(query, [], []);
    return this.buildings.detail(request, id, false);
  }

  @Get(':buildingId/floors/:floorId')
  floorDetail(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Param('floorId') floorId: string,
    @Query() query: unknown
  ) {
    noBody(request);
    reviewObject(query, [], []);
    return this.buildings.floorDetail(request, buildingId, floorId, false);
  }

  @Get(':buildingId/floors')
  floors(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Query() query: unknown
  ) {
    noBody(request);
    return this.buildings.listFloors(request, buildingId, query, false);
  }
}

@Controller('admin/buildings')
export class AdminBuildingController {
  constructor(
    @Inject(BuildingService) private readonly buildings: BuildingService) { }

  @Get()
  list(
    @Req() request: Request,
    @Query() query: unknown) {
    noBody(request);
    return this.buildings.list(request, query, true);
  }

  @Get(':id')
  detail(
    @Req() request: Request,
    @Param('id') id: string,
    @Query() query: unknown
  ) {
    noBody(request);
    reviewObject(query, [], []);
    return this.buildings.detail(request, id, true);
  }

  @Get(':id/events')
  events(
    @Req() request: Request,
    @Param('id') id: string,
    @Query() query: unknown
  ) {
    noBody(request);
    return this.buildings.events(request, id, query);
  }

  @Post()
  @HttpCode(201)
  create(
    @Req() request: Request,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.buildings.create(request, body);
  }

  @Patch(':id')
  update(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.buildings.update(request, id, body);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  deactivate(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.buildings.changeStatus(request, id, body, false);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  reactivate(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.buildings.changeStatus(request, id, body, true);
  }

  @Get(':buildingId/floors/:floorId')
  floorDetail(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Param('floorId') floorId: string,
    @Query() query: unknown
  ) {
    noBody(request);
    reviewObject(query, [], []);
    return this.buildings.floorDetail(request, buildingId, floorId, true);
  }

  @Get(':buildingId/floors')
  floors(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Query() query: unknown
  ) {
    noBody(request);
    return this.buildings.listFloors(request, buildingId, query, true);
  }

  @Post(':buildingId/floors')
  @HttpCode(201)
  createFloor(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.buildings.createFloor(request, buildingId, body);
  }

  @Patch(':buildingId/floors/:floorId')
  updateFloor(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Param('floorId') floorId: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.buildings.updateFloor(request, buildingId, floorId, body);
  }

  @Post(':buildingId/floors/:floorId/deactivate')
  @HttpCode(200)
  deactivateFloor(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Param('floorId') floorId: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.buildings.changeFloorStatus(request, buildingId, floorId, body, false);
  }

  @Post(':buildingId/floors/:floorId/reactivate')
  @HttpCode(200)
  reactivateFloor(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Param('floorId') floorId: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.buildings.changeFloorStatus(request, buildingId, floorId, body, true);
  }
}
