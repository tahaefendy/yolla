import { argon2, createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const PARAMS = { parallelism: 1, tagLength: 32, memory: 19_456, passes: 2 };

function derive(password: string, nonce: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { ...PARAMS, message: password, nonce }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split('.');
  if (!salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export const sixDigits = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export function rateLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const take = (key: string): boolean => {
    const t = now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      hits.set(key, { count: 1, resetAt: t + windowMs });
      return true;
    }
    return ++entry.count <= limit;
  };
  /** İşlenmeyen (kopya) isteğin harcadığı hakkı geri verir. */
  const refund = (key: string) => {
    const entry = hits.get(key);
    if (entry && entry.count > 0) entry.count--;
  };
  return Object.assign(take, { refund });
}

export interface RepeatWindows {
  /** Başarılı istekten sonra kopyalarının reddedildiği süre. */
  successMs: number;
  /** Hata dönen istekten sonra; kısa tutulur ki kullanıcı hemen yeniden deneyebilsin. */
  failureMs: number;
}

/**
 * Aynı isteğin kopyalarını reddeder: ilk gelen kazanır; o işlenirken ve bittikten sonraki
 * kısa pencerede aynı anahtar alınamaz. Alınabilirse bitince çağrılacak işlevi, alınamazsa
 * null döndürür. Bellektedir ve en çok `max` anahtar tutar.
 */
export function repeatGuard({ successMs, failureMs }: RepeatWindows, max = 10_000, now: () => number = Date.now) {
  /** anahtar → kilidin bittiği an; işlenirken Infinity */
  const until = new Map<string, number>();
  return (key: string): ((ok: boolean) => void) | null => {
    const t = now();
    if ((until.get(key) ?? 0) > t) return null;
    until.delete(key);
    if (until.size >= max) {
      for (const [k, end] of until) if (end <= t) until.delete(k);
      // Hâlâ doluysa en eski bitmiş kayıtlar toplu atılır; işlenmekte olanlar asla atılmaz.
      for (const [k, end] of until) {
        if (until.size < max * 0.9) break;
        if (end !== Infinity) until.delete(k);
      }
      if (until.size >= max) return null;
    }
    until.set(key, Infinity);
    return (ok) => {
      const ms = ok ? successMs : failureMs;
      until.delete(key);
      if (ms > 0) until.set(key, now() + ms);
    };
  };
}
