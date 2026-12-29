import { isIP } from 'node:net';
import type { Request } from 'express';

const VERIFIED = Symbol('verifiedClientIp');
export const CLIENT_IP_INVALID = 'CLIENT_IP_INVALID';

// Returns the normalized address, or null when the value is not one plain IPv4/IPv6 address.
export function normalizeIp(value: string): string | null {
  if (value.length > 45 || value.includes('%') || /\s/.test(value)) return null;
  const kind = isIP(value);
  if (kind === 4) return value;
  if (kind !== 6) return null;
  let host: string;
  try {
    host = new URL(`http://[${value}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mapped) {
    const high = parseInt(mapped[1]!, 16), low = parseInt(mapped[2]!, 16);
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  }
  return host;
}

// Production: exactly one valid X-Real-IP header (the ingress overwrites it). X-Forwarded-For is never read.
export function verifyRealIp(request: Request): string | null {
  const raw = request.rawHeaders ?? [];
  let count = 0;
  for (let i = 0; i < raw.length; i += 2) if (raw[i]!.toLowerCase() === 'x-real-ip') count += 1;
  const value = request.headers['x-real-ip'];
  if (count !== 1 || typeof value !== 'string') return null;
  return normalizeIp(value);
}

export function markClientIp(request: Request, ip: string): void {
  (request as unknown as Record<symbol, string>)[VERIFIED] = ip;
}

// The single place that decides which address counts as the caller.
// dev/test ignore X-Real-IP and use the socket address as before.
export function clientIp(request: Request): string {
  const verified = (request as unknown as Record<symbol, string | undefined>)[VERIFIED];
  return verified ?? request.ip ?? request.socket?.remoteAddress ?? 'unknown';
}
