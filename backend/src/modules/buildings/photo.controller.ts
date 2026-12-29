import { Body, CanActivate, Controller, Delete, ExecutionContext, Get, HttpCode, Inject, Injectable, Param, Post, Put, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { CallHandler, NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import { catchError, finalize, throwError, timeout } from 'rxjs';
import { AuthError } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { PhotoService, photoScope, type PhotoRequest } from './photo.service.js';

function read(request: PhotoRequest, query: unknown): void {
  if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
  reviewObject(query, [], []);
}

@Injectable()
export class PhotoUploadGuard implements CanActivate {
  constructor(@Inject(PhotoService) private readonly photos: PhotoService) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PhotoRequest>();
    reviewObject(request.query, [], []);
    await this.photos.prepareUpload(request, photoScope(request.params));
    return true;
  }
}

const Upload = FileInterceptor('file', {
  limits: { fileSize: 5_000_000, files: 1, fields: 1, parts: 2, fieldSize: 64, fieldNameSize: 32, headerPairs: 32 }
});

@Injectable()
export class PhotoMultipartInterceptor extends Upload implements NestInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<PhotoRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    let bytes = 0;
    let rejectLimit: (error: AuthError) => void = () => { };
    const failure = new Promise<never>((_resolve, reject) => { rejectLimit = reject; });
    const fail = (code: 'PHOTO_TOO_LARGE' | 'PHOTO_INPUT_INVALID') => {
      const error = new AuthError(code, code === 'PHOTO_TOO_LARGE' ? 413 : 400);
      response.once('finish', () => { if (!request.complete) request.destroy(); });
      request.photoWork?.cancel();
      rejectLimit(error);
      request.emit('error', error);
    };
    const count = (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 6_000_000) fail('PHOTO_TOO_LARGE');
    };
    const remaining = Math.max(1, (request.photoDeadline ?? Date.now()) - Date.now());
    const timer = setTimeout(() => fail('PHOTO_INPUT_INVALID'), remaining);
    timer.unref();
    const disconnected = () => request.photoWork?.responseEnded(request.file);
    response.once('close', disconnected);
    const release = () => {
      clearTimeout(timer);
      request.removeListener('data', count);
      response.removeListener('close', disconnected);
      request.photoWork?.responseEnded(request.file);
    };
    try {
      if (!/^multipart\/form-data(?:;|$)/i.test(request.headers['content-type'] ?? '')) throw new AuthError('PHOTO_INPUT_INVALID', 400);
      const length = request.headers['content-length'];
      if (length !== undefined && (!/^[0-9]+$/.test(length) || Number(length) > 6_000_000)) throw new AuthError('PHOTO_TOO_LARGE', 413);
      request.on('data', count);
      const stream = await Promise.race([super.intercept(context, next), failure]);
      return stream.pipe(
        timeout({ first: Math.max(1, (request.photoDeadline ?? Date.now()) - Date.now()), with: () => throwError(() => new AuthError('PHOTO_INPUT_INVALID', 400)) }),
        catchError(error => throwError(() => error instanceof AuthError ? error : new AuthError('PHOTO_INPUT_INVALID', 400))),
        finalize(release)
      );
    } catch (error) {
      release();
      if (error instanceof AuthError) throw error;
      const status = (error as { getStatus?: () => number }).getStatus?.();
      throw new AuthError(status === 413 ? 'PHOTO_TOO_LARGE' : 'PHOTO_INPUT_INVALID', status === 413 ? 413 : 400);
    }
  }
}

async function content(photos: PhotoService, request: PhotoRequest, params: Record<string, string>, query: unknown, response: Response, admin: boolean): Promise<void> {
  read(request, query);
  const data = await photos.content(request, photoScope(params), params.photoId, admin);
  response.setHeader('Content-Type', 'image/webp');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Disposition', 'inline; filename="photo.webp"');
  response.setHeader('Content-Length', data.length);
  response.end(data, () => data.fill(0));
}

@Controller('buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos')
export class MemberPhotoController {
  constructor(@Inject(PhotoService) private readonly photos: PhotoService) { }

  @Get()
  list(@Req() request: PhotoRequest, @Param() params: Record<string, string>, @Query() query: unknown) {
    read(request, query);
    return this.photos.list(request, photoScope(params), false);
  }

  @Get(':photoId/content')
  content(@Req() request: PhotoRequest, @Param() params: Record<string, string>, @Query() query: unknown, @Res() response: Response) {
    return content(this.photos, request, params, query, response, false);
  }
}

@Controller('admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/photos')
export class AdminPhotoController {
  constructor(@Inject(PhotoService) private readonly photos: PhotoService) { }

  @Get()
  list(@Req() request: PhotoRequest, @Param() params: Record<string, string>, @Query() query: unknown) {
    read(request, query);
    return this.photos.list(request, photoScope(params), true);
  }

  @Get(':photoId/content')
  content(@Req() request: PhotoRequest, @Param() params: Record<string, string>, @Query() query: unknown, @Res() response: Response) {
    return content(this.photos, request, params, query, response, true);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(PhotoUploadGuard)
  @UseInterceptors(PhotoMultipartInterceptor)
  upload(@Req() request: PhotoRequest, @Param() params: Record<string, string>) {
    return this.photos.upload(request, photoScope(params));
  }

  @Put('order')
  order(@Req() request: PhotoRequest, @Param() params: Record<string, string>, @Query() query: unknown, @Body() body: unknown) {
    reviewObject(query, [], []);
    return this.photos.reorder(request, photoScope(params), body);
  }

  @Delete(':photoId')
  remove(@Req() request: PhotoRequest, @Param() params: Record<string, string>, @Query() query: unknown, @Body() body: unknown) {
    reviewObject(query, [], []);
    return this.photos.remove(request, photoScope(params), params.photoId, body);
  }
}
