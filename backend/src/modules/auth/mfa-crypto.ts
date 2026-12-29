import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { generateSecret, generateSync, generateURI } from 'otplib';
export const MFA_CONFIG = Symbol('MFA_CONFIG');
export type MfaConfig = Readonly<{
  target: 'dev' | 'test' | 'prod';
  keyId: string;
  encryptionKey: string;
  recoverySecret: string
}>;
export type SealedSeed = {
  ciphertext: string;
  nonce: string;
  tag: string;
  keyId: string
};
export class MfaCrypto {
  constructor(readonly config: MfaConfig) { }
  seed(): string {
    return generateSecret({ length: 20 });
  }
  encrypt(seed: string, userId: string, purpose: string): SealedSeed {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(this.config.encryptionKey, 'base64url'), nonce);
    cipher.setAAD(Buffer.from(`${this.config.target}:${userId}:${purpose}`));
    const ciphertext = Buffer.concat([cipher.update(seed, 'utf8'), cipher.final()]);
    return {
      ciphertext: ciphertext.toString('base64url'),
      nonce: nonce.toString('base64url'),
      tag: cipher.getAuthTag().toString('base64url'),
      keyId: this.config.keyId
    };
  }
  decrypt(sealed: SealedSeed, userId: string, purpose: string): string {
    const canonical = (value: string) => typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value)
      && Buffer.from(value, 'base64url').toString('base64url') === value;
    if (sealed.keyId !== this.config.keyId || ![sealed.nonce, sealed.tag, sealed.ciphertext].every(canonical)
      || Buffer.from(sealed.nonce, 'base64url').length !== 12
      || Buffer.from(sealed.tag, 'base64url').length !== 16) throw new Error('MFA key mismatch');
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(this.config.encryptionKey, 'base64url'), Buffer.from(sealed.nonce, 'base64url'));
    decipher.setAAD(Buffer.from(`${this.config.target}:${userId}:${purpose}`));
    decipher.setAuthTag(Buffer.from(sealed.tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  }
  code(seed: string, epochSeconds = Math.floor(Date.now() / 1000), digits: 6 | 8 = 6): string {
    return generateSync({
      secret: seed,
      algorithm: 'sha1',
      digits,
      period: 30,
      epoch: epochSeconds
    });
  }
  step(seed: string, code: string, lastStep = -1, now = Date.now()): number | null {
    if (!/^\d{6}$/.test(code)) return null;
    const current = Math.floor(now / 30000);
    let accepted: number | null = null;
    for (const step of [current - 1, current, current + 1]) {
      if (step < 0) continue;
      const expected = this.code(seed, step * 30);
      if (timingSafeEqual(Buffer.from(code), Buffer.from(expected)) && step > lastStep) accepted = Math.max(accepted ?? -1, step);
    }
    return accepted;
  }
  uri(seed: string, label: string): string {
    return generateURI({
      issuer: 'Space Hub',
      label,
      secret: seed,
      algorithm: 'sha1',
      digits: 6,
      period: 30
    });
  }
  hash(userId: string, generation: string, code: string, domain = 'recovery-code'): string {
    return createHmac('sha256', this.config.recoverySecret).update(`${this.config.target}:${domain}:${userId}:${generation}:${code}`).digest('hex');
  }
  recoveryCodes(): string[] {
    return Array.from({ length: 10 }, () => randomBytes(20).toString('hex').toUpperCase().match(/.{1,5}/g)!.join('-'));
  }
}
