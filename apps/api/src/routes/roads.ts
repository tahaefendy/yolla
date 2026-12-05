import type { Context, Register } from '../context.ts';
import { rateLimiter } from '../security.ts';
import { HttpError, point } from '../validate.ts';

/** Haritada gösterilen yol. Yanıtlar eşleştirmeyle ortak önbellekte tutulur. */
export function roadRoutes(on: Register, ctx: Context) {
  // Önbellekte olmayan çiftler yol sunucusuna gider; tek adres sırayı dolduramasın.
  const newRoadLimit = rateLimiter(60, 60_000);

  const parse = (value: string | null, field: string) => {
    const [lat, lon, extra] = (value ?? '').split(',');
    const valid = lat && lon && extra === undefined;
    return point(valid ? { lat: Number(lat), lon: Number(lon) } : null, field);
  };

  on('GET', '/api/road', 'none', async ({ query, ip }) => {
    const from = parse(query.get('from'), 'from');
    const to = parse(query.get('to'), 'to');
    if (!ctx.roads.available) throw new HttpError(503, 'Yol sunucusu ayarlı değil');
    if (!ctx.roads.cached(from, to) && !newRoadLimit(ip)) throw new HttpError(429, 'Çok fazla yol isteği; biraz sonra deneyin');
    try {
      return await ctx.roads.segment(from, to, 'low');
    } catch (e) {
      console.error('Yol alınamadı', e instanceof Error ? e.message : e);
      throw new HttpError(502, 'Yol alınamadı');
    }
  });
}
