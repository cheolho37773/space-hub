import sharp from 'sharp';
import { extname } from 'node:path';
import { AuthError } from '../auth/auth-security.js';

export const PHOTO_BYTES = 5_000_000;
export type PhotoUpload = { buffer: Buffer; originalname: string; mimetype: string; size: number };
export type EncodedPhoto = { buffer: Buffer; width: number; height: number; byteSize: number };

export class PhotoWork {
  readonly cancellation = new AbortController();
  private claimed = false;
  private finished = false;
  private input?: PhotoUpload;

  constructor(readonly deadline: number, private readonly release: () => void) { }

  check(): void {
    if (this.cancellation.signal.aborted || Date.now() >= this.deadline) {
      throw new AuthError('PHOTO_INPUT_INVALID', 400);
    }
  }

  claim(input?: PhotoUpload): void {
    this.claimed = true;
    this.input = input;
  }

  cancel(): void {
    this.cancellation.abort();
  }

  responseEnded(input?: PhotoUpload): void {
    this.cancel();
    if (!this.claimed) this.finish(input);
  }

  finish(input = this.input): void {
    if (this.finished) return;
    this.finished = true;
    input?.buffer.fill(0);
    this.release();
  }
}

function signature(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function animated(buffer: Buffer, format: string): boolean {
  let offset = format === 'png' ? 8 : 12;
  if (format === 'jpeg') return false;
  while (offset + 8 <= buffer.length) {
    const length = format === 'png' ? buffer.readUInt32BE(offset) : buffer.readUInt32LE(offset + 4);
    const tag = buffer.toString('ascii', offset + (format === 'png' ? 4 : 0), offset + (format === 'png' ? 8 : 4));
    if (tag === 'acTL' || tag === 'ANIM' || tag === 'ANMF') return true;
    const next = offset + 8 + length + (format === 'png' ? 4 : length % 2);
    if (next <= offset || next > buffer.length) break;
    offset = next;
  }
  return false;
}

export class PhotoProcessor {
  private active = 0;

  acquire(): () => void {
    if (this.active >= 2) throw new AuthError('PHOTO_PROCESSING_BUSY', 503, 1);
    this.active++;
    let released = false;
    return () => {
      if (!released) this.active--;
      released = true;
    };
  }

  protected createImage(buffer: Buffer) {
    return sharp(buffer, { limitInputPixels: 20_000_000, failOn: 'warning', sequentialRead: true });
  }

  async encode(file: PhotoUpload, work?: PhotoWork): Promise<EncodedPhoto> {
    if (!file?.buffer?.length || file.size !== file.buffer.length) throw new AuthError('PHOTO_INPUT_INVALID', 400);
    if (file.size > PHOTO_BYTES) throw new AuthError('PHOTO_TOO_LARGE', 413);
    const format = signature(file.buffer);
    const extension = extname(file.originalname).toLowerCase();
    const expected = extension === '.jpg' || extension === '.jpeg' ? 'jpeg'
      : extension === '.png' ? 'png' : extension === '.webp' ? 'webp' : null;
    if (!format || format !== expected || file.mimetype !== `image/${format}`) throw new AuthError('PHOTO_TYPE_UNSUPPORTED', 415);
    if (animated(file.buffer, format)) throw new AuthError('PHOTO_INPUT_INVALID', 400);
    const deadline = Date.now() + 5000;
    const image = this.createImage(file.buffer);
    const stop = () => { image.destroy(); };
    image.on('error', () => { /* Promise completion remains the ownership boundary. */ });
    const timer = setTimeout(stop, 5000);
    timer.unref();
    work?.cancellation.signal.addEventListener('abort', stop, { once: true });
    const check = () => {
      work?.check();
      if (Date.now() >= deadline) throw new AuthError('PHOTO_INPUT_INVALID', 400);
    };
    try {
      check();
      const metadata = await image.metadata();
      check();
      if (metadata.format !== format) throw new AuthError('PHOTO_TYPE_UNSUPPORTED', 415);
      if ((metadata.pages ?? 1) !== 1 || !metadata.width || !metadata.height || metadata.width * metadata.height > 20_000_000) {
        throw new AuthError('PHOTO_INPUT_INVALID', 400);
      }
      const result = await image.autoOrient().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 }).timeout({ seconds: Math.max(1, Math.ceil((deadline - Date.now()) / 1000)) }).toBuffer({ resolveWithObject: true });
      try {
        check();
      } catch (error) {
        result.data.fill(0);
        throw error;
      }
      if (result.data.length > PHOTO_BYTES) {
        result.data.fill(0);
        throw new AuthError('PHOTO_TOO_LARGE', 413);
      }
      return { buffer: result.data, width: result.info.width, height: result.info.height, byteSize: result.data.length };
    } catch (error) {
      if (error instanceof AuthError) throw error;
      throw new AuthError('PHOTO_INPUT_INVALID', 400);
    } finally {
      clearTimeout(timer);
      work?.cancellation.signal.removeEventListener('abort', stop);
      image.destroy();
    }
  }
}
