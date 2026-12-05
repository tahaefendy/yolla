import { fitOnRoad, isBackward, straightPath } from './onroute.ts';
import type { Leg, RoadPath, RoutingProvider } from './routing.ts';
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
  | 'wrong_direction'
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
  /** Alım ve teslim noktası sürücünün yolunun üzerinde (yol çizgisine göre). */
  onRoute?: boolean;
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

/** Güzergâh tanımı: sıralı noktalar (çıkış, ara duraklar, varış) ve kabul edilen sapma. */
export interface RouteLimit {
  points: Point[];
  maxDetourKm: number;
}

interface Candidate {
  detourKm: number;
  /** Çıkıştan itibaren dakika. */
  pickupMin: number;
  dropoffMin: number;
  carriedKm: number;
  baseKm: number;
  onRoute: boolean;
}

/**
 * Sapma sınırını ve yönü sağlayan yerleştirmeler (en az sapmalı önce).
 *
 * `road` (güzergâhın yol çizgisi) varsa yol üzerindeki noktalar ek yol isteği olmadan
 * eşleşir. Mesafeler yalnızca tahminse (`routing.estimated`) karar tamamen çizgiye göredir;
 * gerçek yol sağlayıcısında yolun uzağındaki noktalar için ekleme sapması sorulur.
 */
async function placements(
  route: RouteLimit,
  pickup: Point,
  dropoff: Point,
  routing: RoutingProvider,
  road?: RoadPath[],
): Promise<{ ok: true; list: Candidate[] } | { ok: false; reason: 'over_detour' | 'wrong_direction' }> {
  const fit = road ? fitOnRoad(road, pickup, dropoff) : null;
  const fromRoad: Candidate | null = fit && { ...fit, baseKm: fit.totalKm };
  let candidates: Candidate[];
  if (road && routing.estimated) {
    if (!fromRoad) return { ok: false, reason: 'wrong_direction' };
    candidates = [fromRoad];
  } else if (fromRoad?.onRoute && fromRoad.detourKm <= route.maxDetourKm) {
    candidates = [fromRoad];
  } else {
    candidates = await insertions(route.points, pickup, dropoff, routing);
  }
  const within = candidates.filter((c) => c.detourKm <= route.maxDetourKm).sort((a, b) => a.detourKm - b.detourKm);
  if (within.length === 0) return { ok: false, reason: 'over_detour' };
  // Sapma sınırı geniş olsa da güzergâhın tersine gidecek gönderi eşleşmez.
  if (isBackward(road ?? straightPath(route.points), pickup, dropoff)) return { ok: false, reason: 'wrong_direction' };
  return { ok: true, list: within };
}

/** Alım ve teslim noktasını güzergâha (alım önce olacak şekilde) tüm olası sıralarla ekler. */
async function insertions(base: Point[], pickup: Point, dropoff: Point, routing: RoutingProvider): Promise<Candidate[]> {
  const baseKm = total(await routing.legs(base), 'distanceKm');
  const candidates: Candidate[] = [];
  for (let i = 1; i < base.length; i++) {
    for (let j = i; j < base.length; j++) {
      const path = [...base.slice(0, i), pickup, ...base.slice(i, j), dropoff, ...base.slice(j)];
      const legs = await routing.legs(path);
      const pickupIndex = i;
      const dropoffIndex = j + 1;
      candidates.push({
        detourKm: Math.max(0, total(legs, 'distanceKm') - baseKm),
        pickupMin: total(legs.slice(0, pickupIndex), 'durationMin'),
        dropoffMin: total(legs.slice(0, dropoffIndex), 'durationMin'),
        carriedKm: total(legs.slice(pickupIndex, dropoffIndex), 'distanceKm'),
        baseKm,
        onRoute: false,
      });
    }
  }
  return candidates;
}

const round1 = (km: number) => Math.round(km * 10) / 10;

export type RouteFit =
  | { ok: true; detourKm: number; onRoute: boolean }
  | { ok: false; reason: 'over_detour' | 'wrong_direction' };

/** Yalnızca güzergâh uyumu: zaman ve kapasiteye bakılmaz (öneriler ve güzergâh alarmları). */
export async function routeFit(
  route: RouteLimit,
  pickup: Point,
  dropoff: Point,
  routing: RoutingProvider,
  road?: RoadPath[],
): Promise<RouteFit> {
  const found = await placements(route, pickup, dropoff, routing, road);
  if (!found.ok) return found;
  const best = found.list[0]!;
  return { ok: true, detourKm: round1(best.detourKm), onRoute: best.onRoute };
}

/** Güzergâh, zaman ve kapasite koşullarını sağlayan en az sapmalı yerleştirmeyi puanlar. */
export async function evaluate(
  trip: Trip,
  s: Shipment,
  routing: RoutingProvider,
  used: Used = { kg: 0, liters: 0 },
  road?: RoadPath[],
): Promise<Evaluation> {
  const early = precheck(trip, s, used);
  if (early) return { ok: false, reason: early };

  const found = await placements(
    { points: [trip.origin, ...trip.stops, trip.destination], maxDetourKm: trip.maxDetourKm },
    s.pickup,
    s.dropoff,
    routing,
    road,
  );
  if (!found.ok) return found;

  const depart = Date.parse(trip.departAt);
  const timed = found.list.map((c) => ({ ...c, pickup: depart + c.pickupMin * 60_000, dropoff: depart + c.dropoffMin * 60_000 }));
  const from = Date.parse(s.pickupFrom);
  const to = Date.parse(s.pickupTo);
  // Sürücü erken varırsa pencerenin açılmasını beklemez: koşul zorunludur.
  const inWindow = timed.filter((c) => c.pickup >= from && c.pickup <= to);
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
    overlap: best.baseKm > 0 ? clamp01(best.carriedKm / best.baseKm) : 0,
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
      detourKm: round1(best.detourKm),
      pickupAt: new Date(best.pickup).toISOString(),
      dropoffAt: new Date(best.dropoff).toISOString(),
      ...(best.onRoute ? { onRoute: true } : {}),
    },
  };
}

/** Rota sunucusu aynı anda yüzlerce istekle boğulmasın diye küçük gruplar halinde. */
async function rank(jobs: (() => Promise<Evaluation>)[]): Promise<Match[]> {
  const results: Evaluation[] = [];
  for (let i = 0; i < jobs.length; i += 4) results.push(...(await Promise.all(jobs.slice(i, i + 4).map((job) => job()))));
  return results.flatMap((r) => (r.ok ? [r.match] : [])).sort((a, b) => b.score - a.score);
}

export const rankTrips = (
  s: Shipment,
  trips: { trip: Trip; used?: Used; road?: RoadPath[] }[],
  routing: RoutingProvider,
) => rank(trips.map((t) => () => evaluate(t.trip, s, routing, t.used, t.road)));

/** Bir yolculuğa uyan gönderiler (sürücü tarafı). */
export const rankShipments = (
  trip: Trip,
  shipments: Shipment[],
  routing: RoutingProvider,
  used?: Used,
  road?: RoadPath[],
) => rank(shipments.map((s) => () => evaluate(trip, s, routing, used, road)));
