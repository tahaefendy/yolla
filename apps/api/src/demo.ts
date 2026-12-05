// Yalnızca geliştirme: toplu test verisi (`npm run test-verisi`) yüklüyse, arama yapıldığında
// o güzergâha ve zamana uyan 3 sahte yolculuk veya gönderi üretilir. Her il çiftini, günü ve
// saati önceden üretmek milyonlarca kayıt gerektirirdi.
import { createHash } from 'node:crypto';
import { areaOf, quoteFee, type Point, type Shipment, type Trip } from '@yolla/core';
import type { Context } from './context.ts';

export const DEMO_DOMAIN = '@toplu.yolla.test';
const COUNT = 3;
const HOUR = 3_600_000;

function owners(ctx: Context, role: 'driver' | 'sender', near: Point) {
  const all = ctx.db.users.filter((u) => u.email.endsWith(DEMO_DOMAIN) && u.roles.includes(role) && ctx.approved(u.id, role));
  if (all.length < COUNT) return [];
  // İlk kayıt aranan ilin test hesabıdır.
  const province = areaOf(near).label.split(', ').at(-1)!;
  const start = Math.max(0, all.findIndex((u) => u.name.endsWith(` ${province}`)));
  return Array.from({ length: COUNT }, (_, i) => all[(start + i) % all.length]!);
}

const prefix = (...parts: unknown[]) => `demo-${createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20)}-`;

export async function demoTrips(ctx: Context, s: Pick<Shipment, 'pickup' | 'dropoff' | 'pickupFrom' | 'pickupTo' | 'weightKg' | 'volumeLiters'>) {
  if (!ctx.config.demoSupply) return;
  const id = prefix('trip', s.pickup, s.dropoff, s.pickupFrom, s.pickupTo, s.weightKg, s.volumeLiters);
  const from = Math.max(Date.parse(s.pickupFrom), Date.now() + HOUR / 4);
  const to = Date.parse(s.pickupTo);
  if (to <= from || ctx.db.trips.some((t) => t.id.startsWith(id))) return;
  const drivers = owners(ctx, 'driver', s.pickup);
  drivers.forEach((u, i) => {
    ctx.db.trips.push({
      id: id + i,
      driverId: u.id,
      origin: s.pickup,
      destination: s.dropoff,
      stops: [],
      departAt: new Date(from + ((to - from) * (i + 1)) / (COUNT + 1)).toISOString(),
      capacityKg: Math.min(100, Math.max(30, Math.ceil(s.weightKg) + 10)),
      capacityLiters: Math.min(1000, Math.max(150, Math.ceil(s.volumeLiters) + 50)),
      maxDetourKm: 20,
      status: 'active',
    });
  });
  if (drivers.length) await ctx.store.save();
}

export async function demoShipments(ctx: Context, t: Pick<Trip, 'origin' | 'destination' | 'departAt' | 'capacityKg' | 'capacityLiters'>) {
  if (!ctx.config.demoSupply) return;
  const id = prefix('shipment', t.origin, t.destination, t.departAt, t.capacityKg, t.capacityLiters);
  const depart = Date.parse(t.departAt);
  if (depart <= Date.now() || ctx.db.shipments.some((s) => s.id.startsWith(id))) return;
  const senders = owners(ctx, 'sender', t.origin);
  if (!senders.length) return;
  const [leg] = await ctx.routing.legs([t.origin, t.destination]);
  const sizes = [
    { kg: 0.5, liters: 2, text: 'Evrak dosyası' },
    { kg: 3, liters: 15, text: 'Ayakkabı kutusu' },
    { kg: 10, liters: 50, text: 'Kitap kolisi' },
  ];
  // Beklemede başka bir istek aynı kayıtları eklemiş olabilir.
  if (ctx.db.shipments.some((s) => s.id.startsWith(id))) return;
  senders.forEach((u, i) => {
    const weightKg = Math.min(sizes[i]!.kg, t.capacityKg);
    const volumeLiters = Math.min(sizes[i]!.liters, t.capacityLiters);
    ctx.db.shipments.push({
      id: id + i,
      senderId: u.id,
      pickup: t.origin,
      dropoff: t.destination,
      pickupFrom: new Date(depart - 3 * HOUR).toISOString(),
      pickupTo: new Date(depart + 3 * HOUR).toISOString(),
      deliverBy: new Date(depart + 72 * HOUR).toISOString(),
      weightKg,
      volumeLiters,
      description: sizes[i]!.text,
      prohibitedDeclaration: true,
      fee: quoteFee(leg!.distanceKm, weightKg, volumeLiters),
      status: 'open',
    });
  });
  await ctx.store.save();
}
