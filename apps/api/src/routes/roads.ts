import type { RoadPath } from '@yolla/core';
import type { Context, Register } from '../context.ts';
import { HttpError, point } from '../validate.ts';

const MAX_CACHED = 500;

/** Haritada gösterilen yol. Yanıtlar bellekte tutulur; yol sunucusuna aynı soru tekrar gitmez. */
export function roadRoutes(on: Register, ctx: Context) {
  const cache = new Map<string, Promise<RoadPath>>();

  const parse = (value: string | null, field: string) => {
    const [lat, lon, extra] = (value ?? '').split(',');
    const valid = lat && lon && extra === undefined;
    return point(valid ? { lat: Number(lat), lon: Number(lon) } : null, field);
  };

  on('GET', '/api/road', 'none', async ({ query }) => {
    const from = parse(query.get('from'), 'from');
    const to = parse(query.get('to'), 'to');
    if (!ctx.road) throw new HttpError(503, 'Yol sunucusu ayarlı değil');
    const key = [from.lat, from.lon, to.lat, to.lon].map((n) => n.toFixed(4)).join();
    let road = cache.get(key);
    if (!road) {
      road = ctx.road(from, to);
      cache.set(key, road);
      if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
    }
    try {
      return await road;
    } catch (e) {
      // Başarısız yanıt saklanmaz.
      cache.delete(key);
      console.error('Yol alınamadı', e instanceof Error ? e.message : e);
      throw new HttpError(502, 'Yol alınamadı');
    }
  });
}
