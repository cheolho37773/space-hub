import { Body, Controller, HttpCode, Inject, Injectable, Post, Req } from '@nestjs/common';
import { clientIp } from '../../common/http/client-ip.js';
import { RATE_LIMITS } from '../auth/rate-limits.js';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { BuildingService } from '../buildings/building.service.js';
import { participantSearchInput, participantSearchPattern } from './participant-policy.js';

type SearchMember = { id: string; name: string; department: string | null };

@Injectable()
export class ParticipantSearchService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  async search(request: Request, value: unknown) {
    const initial = await this.gate.initial(request, false, false);
    const authorize = () => {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, initial.tokenHash);
    };
    authorize();
    const input = participantSearchInput(value, request.query);
    return this.gate.safe(async () => {
      await this.auth.browser.rate('participant-search-user', initial.id, RATE_LIMITS.participantSearch.user);
      await this.auth.browser.rate('participant-search-ip', clientIp(request), RATE_LIMITS.participantSearch.ip);
      return this.db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
        await this.gate.actor(tx, request, initial, false, false);
        const pattern = participantSearchPattern(input.query);
        const rows = await tx.$queryRaw<SearchMember[]>`
          SELECT id,name,department FROM app.users
          WHERE status='ACTIVE' AND id<>${initial.id}::uuid
            AND (name ILIKE ${pattern} ESCAPE ${'\\'} OR department ILIKE ${pattern} ESCAPE ${'\\'})
          ORDER BY name ASC,department ASC NULLS LAST,id ASC LIMIT 21 OFFSET ${input.offset}::int
        `;
        await this.gate.actor(tx, request, initial, false, false);
        authorize();
        return { items: rows.slice(0, 20), nextOffset: rows.length > 20 && input.offset + 20 <= 1000 ? input.offset + 20 : null };
      }, { timeout: 5000 });
    });
  }
}

@Controller('reservation-participants')
export class ParticipantSearchController {
  constructor(@Inject(ParticipantSearchService) private readonly participants: ParticipantSearchService) { }

  @Post('search')
  @HttpCode(200)
  search(@Req() request: Request, @Body() body: unknown) {
    return this.participants.search(request, body);
  }
}
