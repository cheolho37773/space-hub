import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import type { ValidationError } from 'class-validator';
import helmet from 'helmet';
import { ErrorFilter } from './error.filter.js';
import { CLIENT_IP_INVALID, markClientIp, verifyRealIp } from './client-ip.js';

export type RequestLog = Readonly<{
  timestamp: string;
  requestId: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
  errorCode?: string
}>;
export type LogSink = (record: RequestLog) => void;
export const jsonLog: LogSink = record => console.log(JSON.stringify(record));
function safeValidationDetails(errors: ValidationError[]): { field: string; code: string }[] {
  return errors.flatMap(error => Object.keys(error.constraints ?? {}).map(code => ({
    field: code === 'whitelistValidation' || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(error.property) ? 'unknown' : error.property,
    code,
  }))).slice(0, 20);
}
export type HttpOptions = Readonly<{ production?: boolean }>;
export function configureHttp(app: NestExpressApplication, sink: LogSink = jsonLog, options: HttpOptions = {}): void {
  const express = app.getHttpAdapter().getInstance();
  express.disable('x-powered-by');
  express.set('trust proxy', false);
  app.use((request: Request, response: Response, next: NextFunction) => {
    const started = performance.now();
    const requestId = randomUUID();
    response.locals.requestId = requestId;
    response.setHeader('X-Request-ID', requestId);
    const privatePrefixes = [
      '/api/spaces',
      '/api/reservations',
      '/api/me/reservations',
      '/api/reservation-participants',
      '/api/amenities',
      '/api/buildings',
      '/api/admin/buildings',
      '/api/auth',
      '/api/admin/membership-applications',
      '/api/membership/application',
      '/api/admin/members',
      '/api/admin/slack',
      '/api/admin/notification-settings',
      '/api/account',
      '/api/demo',
      '/api/admin/password-reset-requests'
    ];
    if (privatePrefixes.some(prefix => request.path === prefix || request.path.startsWith(prefix + '/'))) {
      response.setHeader('Cache-Control', 'no-store');
    }
    if (request.path.startsWith('/api/admin/password-reset-requests') || request.path.startsWith('/api/auth/password')) {
      response.setHeader('Cache-Control', 'no-store, no-cache');
    }
    if ((request.path.startsWith('/api/auth/google') || request.path.startsWith('/api/auth/login-methods'))) {
      response.setHeader('Cache-Control', 'no-store, no-cache');
      response.setHeader('Referrer-Policy', 'no-referrer');
    }
    response.once('finish', () => {
      const matchedPath = request.route?.path;
      // Nest 12's not-found handler is registered as the fixed *path fallback.
      const route = typeof matchedPath === 'string' && matchedPath !== '*path' ? matchedPath : 'UNMATCHED';
      const method = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(request.method) ? request.method : 'OTHER';
      sink({
        timestamp: new Date().toISOString(),
        requestId,
        method,
        route,
        status: response.statusCode,
        durationMs: Math.round((performance.now() - started) * 100) / 100,
        ...(response.locals.errorCode ? { errorCode: response.locals.errorCode } : {})
      });
    });
    next();
  });
  if (options.production) {
    // Behind the ingress only: everything except the health probes needs exactly one valid X-Real-IP.
    // Express routes ignore case, so the exemption is an exact allow list instead of an '/api' prefix check.
    app.use((request: Request, response: Response, next: NextFunction) => {
      if (['/api/health/live', '/api/health/ready'].includes(request.path)) return next();
      const ip = verifyRealIp(request);
      if (!ip) {
        response.locals.errorCode = CLIENT_IP_INVALID;
        response.status(400).json({
          error: { code: CLIENT_IP_INVALID, message: 'Client address could not be determined' },
          requestId: response.locals.requestId
        });
        return;
      }
      markClientIp(request, ip);
      next();
    });
  }
  app.use(helmet());
  app.useBodyParser('json', {
    limit: '64kb',
    type: request => request.method === 'POST'
      && /^\/api\/spaces\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/reservations\/?$/i.test(request.url?.split('?')[0] ?? '')
      && request.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json'
  });
  app.useBodyParser('json', { limit: '32kb' });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
    exceptionFactory: errors => new BadRequestException({ code: 'VALIDATION_FAILED', details: safeValidationDetails(errors) }),
  }));
  app.useGlobalFilters(new ErrorFilter());
}
