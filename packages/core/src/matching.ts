import type { Leg, RoutingProvider } from './routing.ts';
import type { Point, Shipment, Trip } from './types.ts';

/** Dört puan bileşeni; ağırlıklar toplamı 100. */
export const WEIGHTS = { detour: 40, time: 25, overlap: 20, capacity: 15 } as const;

export type Rejection =
  | 'own_shipment'
  | 'trip_inactive'
  | 'shipment_not_open'
  | 'missing_declaration'
  | 'over_weight'
  | 'over_volume'
  | 'over_detour'
  | 'pickup_window'
  | 'deadline';

export interface Used {
  kg: number;
  liters: number;
}

export interface Match {
  tripId: string;
  shipmentId: string;
  score: number;
  parts: Record<keyof typeof WEIGHTS, number>;
  detourKm: number;
  pickupAt: string;
  dropoffAt: string;
}

export type Evaluation = { ok: true; match: Match } | { ok: false; reason: Rejection };

const HOUR = 3_600_000;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const total = (legs: Leg[], k: keyof Leg) => legs.reduce((s, l) => s + l[k], 0);

function precheck(trip: Trip, s: Shipment, used: Used): Rejection | null {
  if (trip.driverId === s.senderId) return 'own_shipment';
  if (trip.status !== 'active') return 'trip_inactive';
  if (s.status !== 'open') return 'shipment_not_open';
  if (!s.prohibitedDeclaration) return 'missing_declaration';
  if (s.weightKg > trip.capacityKg - used.kg) return 'over_weight';
  if (s.volumeLiters > trip.capacityLiters - used.liters) return 'over_volume';
  if (Date.parse(trip.departAt) > Date.parse(s.pickupTo)) return 'pickup_window';
  return null;
}

/**
 * Alım ve teslim noktasını güzergâha (alım önce olacak şekilde) tüm olası
 * sıralarla ekler; zaman koşullarını sağlayan en az sapmalı sırayı puanlar.
 */
export async function evaluate(
  trip: Trip,
  s: Shipment,
  routing: RoutingProvider,
  used: Used = { kg: 0, liters: 0 },
): Promise<Evaluation> {
  const early = precheck(trip, s, used);
  if (early) return { ok: false, reason: early };

  const base: Point[] = [trip.origin, ...trip.stops, trip.destination];
  const baseKm = total(await routing.legs(base), 'distanceKm');
  const depart = Date.parse(trip.departAt);

  const candidates: { detourKm: number; pickup: number; dropoff: number; carriedKm: number }[] = [];
  for (let i = 1; i < base.length; i++) {
    for (let j = i; j < base.length; j++) {
      const path = [...base.slice(0, i), s.pickup, ...base.slice(i, j), s.dropoff, ...base.slice(j)];
      const legs = await routing.legs(path);
      const pickupIndex = i;
      const dropoffIndex = j + 1;
      candidates.push({
        detourKm: Math.max(0, total(legs, 'distanceKm') - baseKm),
        pickup: depart + total(legs.slice(0, pickupIndex), 'durationMin') * 60_000,
        dropoff: depart + total(legs.slice(0, dropoffIndex), 'durationMin') * 60_000,
        carriedKm: total(legs.slice(pickupIndex, dropoffIndex), 'distanceKm'),
      });
    }
  }
  candidates.sort((a, b) => a.detourKm - b.detourKm);

  const within = candidates.filter((c) => c.detourKm <= trip.maxDetourKm);
  if (within.length === 0) return { ok: false, reason: 'over_detour' };

  const from = Date.parse(s.pickupFrom);
  const to = Date.parse(s.pickupTo);
  // Sürücü erken varırsa pencerenin açılmasını beklemez: koşul zorunludur.
  const inWindow = within.filter((c) => c.pickup >= from && c.pickup <= to);
  if (inWindow.length === 0) return { ok: false, reason: 'pickup_window' };

  const deadline = Date.parse(s.deliverBy);
  const best = inWindow.find((c) => c.dropoff <= deadline);
  if (!best) return { ok: false, reason: 'deadline' };

  const half = (to - from) / 2;
  const centered = half > 0 ? 1 - Math.abs(best.pickup - (from + half)) / half : 1;
  const slack = clamp01((deadline - best.dropoff) / (12 * HOUR));
  const load = Math.max(
    (used.kg + s.weightKg) / trip.capacityKg,
    (used.liters + s.volumeLiters) / trip.capacityLiters,
  );

  const fractions = {
    detour: trip.maxDetourKm > 0 ? clamp01(1 - best.detourKm / trip.maxDetourKm) : 1,
    time: clamp01(0.5 * centered + 0.5 * slack),
    overlap: baseKm > 0 ? clamp01(best.carriedKm / baseKm) : 0,
    capacity: clamp01(1 - load / 2),
  };
  const parts = {
    detour: Math.round(fractions.detour * WEIGHTS.detour),
    time: Math.round(fractions.time * WEIGHTS.time),
    overlap: Math.round(fractions.overlap * WEIGHTS.overlap),
    capacity: Math.round(fractions.capacity * WEIGHTS.capacity),
  };

  return {
    ok: true,
    match: {
      tripId: trip.id,
      shipmentId: s.id,
      score: parts.detour + parts.time + parts.overlap + parts.capacity,
      parts,
      detourKm: Math.round(best.detourKm * 10) / 10,
      pickupAt: new Date(best.pickup).toISOString(),
      dropoffAt: new Date(best.dropoff).toISOString(),
    },
  };
}

export async function rankTrips(
  s: Shipment,
  trips: { trip: Trip; used?: Used }[],
  routing: RoutingProvider,
): Promise<Match[]> {
  const results: Evaluation[] = [];
  // Rota sunucusu aynı anda yüzlerce istekle boğulmasın diye küçük gruplar halinde.
  for (let i = 0; i < trips.length; i += 4) {
    results.push(...(await Promise.all(trips.slice(i, i + 4).map((t) => evaluate(t.trip, s, routing, t.used)))));
  }
  return results.flatMap((r) => (r.ok ? [r.match] : [])).sort((a, b) => b.score - a.score);
}
