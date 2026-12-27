import { Controller, Get, Inject, Injectable, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { BuildingService } from '../buildings/building.service.js';
import {
  MY_RESERVATIONS_PAGE_SIZE, myReservationsOrder, myReservationsPage, myReservationsQuery, myReservationsWhere
} from './my-reservations-policy.js';

@Injectable()
export class MyReservationsService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService
  ) { }

  async list(request: Request) {
    const initial = await this.gate.initial(request, false, false);
    // Query values are validated here and never logged.
    const query = myReservationsQuery(request.query);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
      await this.gate.actor(tx, request, initial, false, false);
      const now = (await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`)[0].now;
      const rows = await tx.reservation.findMany({
        where: myReservationsWhere(query, initial.id, now),
        orderBy: myReservationsOrder(query.scope),
        take: MY_RESERVATIONS_PAGE_SIZE + 1,
        select: {
          id: true, title: true, startAt: true, endAt: true, status: true, organizerId: true,
          space: { select: { id: true, name: true, type: true, floor: { select: { id: true, name: true, building: { select: { id: true, name: true } } } } } }
        }
      });
      await this.gate.actor(tx, request, initial, false, false);
      return myReservationsPage(rows, initial.id, now);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 }));
  }
}

@Controller('me/reservations')
export class MyReservationsController {
  constructor(@Inject(MyReservationsService) private readonly service: MyReservationsService) { }

  @Get()
  list(@Req() request: Request) {
    return this.service.list(request);
  }
}
