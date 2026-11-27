import { Body, Controller, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { reviewObject } from '../membership-review/review-policy.js';
import { ActivationService } from './activation.service.js';

@Controller('admin/buildings')
export class ActivationController {
  constructor(
    @Inject(ActivationService) private readonly activation: ActivationService
  ) { }

  @Post(':buildingId/descendants/activation-preview')
  @HttpCode(200)
  buildingPreview(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.activation.descendants(request, buildingId, undefined, body, false);
  }

  @Post(':buildingId/descendants/activate')
  @HttpCode(200)
  buildingActivate(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.activation.descendants(request, buildingId, undefined, body, true);
  }

  @Post(':buildingId/floors/:floorId/descendants/activation-preview')
  @HttpCode(200)
  floorPreview(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Param('floorId') floorId: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.activation.descendants(request, buildingId, floorId, body, false);
  }

  @Post(':buildingId/floors/:floorId/descendants/activate')
  @HttpCode(200)
  floorActivate(
    @Req() request: Request,
    @Param('buildingId') buildingId: string,
    @Param('floorId') floorId: string,
    @Body() body: unknown,
    @Query() query: unknown
  ) {
    reviewObject(query, [], []);
    return this.activation.descendants(request, buildingId, floorId, body, true);
  }
}
