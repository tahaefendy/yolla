/**
 * Girişsiz öneriler: yola çıkacağını söyleyene güzergâhına uyan açık gönderiler,
 * gönderi göndereceğine uyan açık yolculuklar.
 *
 * Gizlilik: yalnızca onaylı ve askıda olmayan hesapların açık ilanları listelenir.
 * Yanıtta kimlik, ad, iletişim, açıklama, fotoğraf, tam adres / koordinat veya saat
 * yoktur. Eşleştirme de (hem ilanın hem sorgunun) il / ilçe merkezleriyle yapılır;
 * böylece ardışık sorgularla tam nokta tahmin edilemez ve girişsiz sorgulardan yol
 * sunucusuna yalnızca il / ilçe merkezleri gider.
 */
import { demoShipments, demoTrips } from '../demo.ts';
import {
  areaOf,
  estimateRouting,
  routeFit,
  SIZE_CLASSES,
  sizeClass,
  type Area,
  type SizeId,
  type TrustLevel,
} from '@yolla/core';
import type { Context, Register, Request } from '../context.ts';
import { rateLimiter } from '../security.ts';
import { HttpError, num, point, str } from '../validate.ts';

/** En yakın tarihli bu kadar ilan taranır. */
const MAX_SCANNED = 200;
const MAX_RESULTS = 12;
const ROAD_WAIT_MS = 4_000;

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
const day = (iso: string) => dayFormat.format(new Date(iso));

/** Kalan yere tamamen sığan en büyük paket sınıfı. */
function largestFit(kg: number, liters: number): SizeId | undefined {
  const [before, last] = SIZE_CLASSES.slice(-2) as [(typeof SIZE_CLASSES)[number], (typeof SIZE_CLASSES)[number]];
  if (kg > before.maxKg && liters > before.maxLiters) return last.id;
  return SIZE_CLASSES.filter((c) => kg >= c.maxKg && liters >= c.maxLiters).pop()?.id;
}

interface Ranked {
  onDate: boolean;
  onRoute: boolean;
  detourKm: number;
  sort: string;
}

/** Seçilen gün, sonra yol üzerinde olan, sonra az sapma, sonra yakın tarih. */
const best = <T extends Ranked>(list: T[]) =>
  list
    .sort(
      (a, b) =>
        Number(b.onDate) - Number(a.onDate) || Number(b.onRoute) - Number(a.onRoute) || a.detourKm - b.detourKm || a.sort.localeCompare(b.sort),
    )
    .slice(0, MAX_RESULTS)
    .map(({ sort: _sort, ...rest }) => rest);

export function suggestionRoutes(on: Register, ctx: Context) {
  const { db, used, approved, inactive, blocked } = ctx;
  const limit = rateLimiter(60, 10 * 60_000);
  // Girişsiz sonuçlar yerel hesapla: ilan başına yol sunucusuna istek gitmez.
  const local = estimateRouting();

  const visible = (ownerId: string, role: 'driver' | 'sender', viewerId?: string) =>
    !inactive(ownerId) &&
    approved(ownerId, role) &&
    Boolean(ctx.userById(ownerId)?.roles.includes(role)) &&
    (!viewerId || (viewerId !== ownerId && !blocked(viewerId, ownerId)));

  /** Yalnızca güven seviyesi; puan, teslimat sayısı ve yorum gitmez. */
  const level = (userId: string, role: 'driver' | 'sender'): TrustLevel => ctx.trust(userId, role).level;

  const roadState = (missing: boolean) => (!ctx.roads.available ? ('none' as const) : missing ? ('partial' as const) : ('ok' as const));

  const openTrips = (viewerId?: string) =>
    db.trips.filter((t) => t.status === 'active' && Date.parse(t.departAt) > Date.now() && visible(t.driverId, 'driver', viewerId));
  const openShipments = (viewerId?: string) =>
    db.shipments.filter((s) => s.status === 'open' && Date.parse(s.pickupTo) > Date.now() && visible(s.senderId, 'sender', viewerId));

  /** Gönderi göndereceğim: nereden-nereye → uyan sürücü güzergâhları. */
  async function trips(from: Area, to: Area, date: string, need: { kg: number; liters: number }, viewerId?: string) {
    const scanned = openTrips(viewerId)
      .sort((a, b) => a.departAt.localeCompare(b.departAt))
      .slice(0, MAX_SCANNED)
      .map((trip) => ({ trip, route: [trip.origin, ...trip.stops, trip.destination].map(areaOf) }));
    const roads = await Promise.all(scanned.map((x) => ctx.roads.path(x.route, { waitMs: ROAD_WAIT_MS, priority: 'low' })));
    // Yol beklenirken ilan veya hesap kapanmış olabilir.
    const still = new Set(openTrips(viewerId));
    const found = [];
    for (const [i, { trip, route }] of scanned.entries()) {
      if (!still.has(trip)) continue;
      const capacity = ctx.effectiveTrip(trip);
      const load = used(trip.id);
      const kg = capacity.capacityKg - load.kg;
      const liters = capacity.capacityLiters - load.liters;
      const size = largestFit(kg, liters);
      if (!size || need.kg > kg || need.liters > liters) continue;
      const fit = await routeFit({ points: route, maxDetourKm: trip.maxDetourKm }, from, to, local, roads[i]);
      if (!fit.ok) continue;
      const departs = day(trip.departAt);
      found.push({
        route,
        date: departs,
        size,
        trust: level(trip.driverId, 'driver'),
        detourKm: Math.round(fit.detourKm),
        onRoute: fit.onRoute,
        onDate: departs === date,
        sort: trip.departAt,
      });
    }
    return { results: best(found), roads: roadState(roads.some((r) => !r)) };
  }

  /** Yola çıkacağım: güzergâh → yol üzerindeki veya sapmayla alınabilecek açık gönderiler. */
  async function shipments(from: Area, to: Area, date: string, maxDetourKm: number, space: { kg: number; liters: number }, viewerId?: string) {
    const road = await ctx.roads.path([from, to], { waitMs: ROAD_WAIT_MS, priority: 'low' });
    const scanned = openShipments(viewerId)
      .sort((a, b) => a.pickupFrom.localeCompare(b.pickupFrom))
      .slice(0, MAX_SCANNED);
    const found = [];
    for (const s of scanned) {
      if (s.weightKg > space.kg || s.volumeLiters > space.liters) continue;
      const pickup = areaOf(s.pickup);
      const dropoff = areaOf(s.dropoff);
      const fit = await routeFit({ points: [from, to], maxDetourKm }, pickup, dropoff, local, road);
      if (!fit.ok) continue;
      const first = day(s.pickupFrom);
      const last = day(s.pickupTo);
      found.push({
        pickup,
        dropoff,
        pickupFrom: first,
        pickupTo: last,
        deliverBy: day(s.deliverBy),
        size: sizeClass(s.weightKg, s.volumeLiters).id,
        ...(s.fee ? { fee: s.fee.amount } : {}),
        trust: level(s.senderId, 'sender'),
        detourKm: Math.round(fit.detourKm),
        onRoute: fit.onRoute,
        onDate: first <= date && date <= last,
        sort: s.pickupFrom,
      });
    }
    return { results: best(found), roads: roadState(!road) };
  }

  on(
    'POST',
    '/api/public/suggestions',
    'none',
    async ({ body, user, ip }: Request) => {
      if (!limit(ip)) throw new HttpError(429, 'Çok fazla arama; biraz sonra yeniden deneyin');
      if (body.kind !== 'trips' && body.kind !== 'shipments') throw new HttpError(400, 'Geçersiz alan: kind');
      const from = areaOf(point(body.from, 'from'));
      const to = areaOf(point(body.to, 'to'));
      const date = body.date === undefined || body.date === '' ? '' : str(body.date, 'date', 10, 10);
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Geçersiz alan: date');
      const optional = (v: unknown, field: string, max: number, fallback: number) => (v === undefined ? fallback : num(v, field, 0, max));
      if (body.kind === 'trips') {
        const need = { kg: optional(body.weightKg, 'weightKg', 100, 0), liters: optional(body.volumeLiters, 'volumeLiters', 1000, 0) };
        const start = new Date(date ? `${date}T09:00:00+03:00` : Date.now() + 86_400_000);
        if (!Number.isNaN(start.getTime())) {
          await demoTrips(ctx, {
            pickup: from,
            dropoff: to,
            pickupFrom: start.toISOString(),
            pickupTo: new Date(start.getTime() + 12 * 3_600_000).toISOString(),
            weightKg: need.kg || 1,
            volumeLiters: need.liters || 5,
          });
        }
        return trips(from, to, date, need, user?.id);
      }
      const space = { kg: optional(body.weightKg, 'weightKg', 100, 100), liters: optional(body.volumeLiters, 'volumeLiters', 1000, 1000) };
      const departAt = new Date(date ? `${date}T12:00:00+03:00` : Date.now() + 86_400_000);
      if (!Number.isNaN(departAt.getTime())) {
        await demoShipments(ctx, { origin: from, destination: to, departAt: departAt.toISOString(), capacityKg: space.kg, capacityLiters: space.liters });
      }
      return shipments(from, to, date, optional(body.maxDetourKm, 'maxDetourKm', 100, 20), space, user?.id);
    },
    { readOnly: true },
  );
}
