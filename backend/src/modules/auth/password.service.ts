import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

const MEMORY = 19456, PASSES = 2, PARALLELISM = 1;
const HEADER = '$argon2id$v=19$m=19456,t=2,p=1$';
function validPassword(value: unknown): value is string {
  // Resource bound, not a policy for future public sign-up.
  return typeof value === 'string' && Buffer.byteLength(value, 'utf8') > 0
    && Buffer.byteLength(value, 'utf8') <= 1024
    && !value.includes('\0');
}
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        memory: MEMORY,
        passes: PASSES,
        parallelism: PARALLELISM,
        tagLength: 32
      },
      (error, key) => error ? reject(new Error('Password hashing unavailable')) : resolve(key)
    );
  });
}
export async function hashPassword(password: unknown): Promise<string> {
  if (!validPassword(password)) throw new Error('Invalid password input');
  const salt = randomBytes(16);
  try {
    return `${HEADER}${salt.toString('base64').replace(/=+$/, '')}$${(await derive(password, salt)).toString('base64').replace(/=+$/, '')}`;
  }
  catch {
    throw new Error('Password hashing unavailable');
  }
}
export async function verifyPassword(password: unknown, phc: unknown): Promise<boolean> {
  if (!validPassword(password) || typeof phc !== 'string' || phc.length > 256 || !phc.startsWith(HEADER)) return false;
  const parts = phc.slice(HEADER.length).split('$');
  if (parts.length !== 2 || !/^[A-Za-z0-9+/]{22}$/.test(parts[0]!)
    || !/^[A-Za-z0-9+/]{43}$/.test(parts[1]!)) return false;
  const salt = Buffer.from(parts[0]!, 'base64'), expected = Buffer.from(parts[1]!, 'base64');
  if (salt.length !== 16 || expected.length !== 32
    || salt.toString('base64').replace(/=+$/, '') !== parts[0]
    || expected.toString('base64').replace(/=+$/, '') !== parts[1]) return false;
  try {
    return timingSafeEqual(await derive(password, salt), expected);
  } catch {
    return false;
  }
}
