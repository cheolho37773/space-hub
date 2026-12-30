import { Inject, Injectable, RequestMethod, type CanActivate, type ExecutionContext, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from '../auth/auth-security.js';
import { isProtectedDemoMember } from './demo-policy.js';
import { DEMO_ROUTES } from './demo-routes.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const list = (value: unknown): string[] => (Array.isArray(value) ? value : [value ?? '']).map(String);

// 'METHOD controller/path' for every path a handler serves, or none when it is not a route.
export function routeKeys(controller: Type<unknown>, handler: object): string[] {
  const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
  if (method === undefined) return [];
  return list(Reflect.getMetadata(PATH_METADATA, controller)).flatMap(base =>
    list(Reflect.getMetadata(PATH_METADATA, handler)).map(path =>
      `${RequestMethod[method]} ${[base, path].map(part => part.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`));
}

// Runs before every other guard, demo profile only.
@Injectable()
export class DemoRouteGuard implements CanActivate {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rules = routeKeys(context.getClass(), context.getHandler()).map(key => DEMO_ROUTES.get(key));
    if (!rules.length || rules.some(rule => rule === undefined || rule === 'BLOCK')) throw new AuthError('DEMO_DISABLED', 403);
    if (rules.includes('SAMPLE_MEMBER')) await this.requireSampleMember(context.switchToHttp().getRequest<Request>());
    return true;
  }

  private async requireSampleMember(request: Request): Promise<void> {
    const id = request.params.id;
    // A malformed or unknown id falls through to the endpoint, which answers as usual.
    if (typeof id !== 'string' || !UUID.test(id)) return;
    let target: { email: string } | null;
    try {
      target = await this.db.user.findUnique({ where: { id }, select: { email: true } });
    } catch {
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
    if (target && isProtectedDemoMember(target.email)) throw new AuthError('DEMO_DISABLED', 403);
  }
}
