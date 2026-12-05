/**
 * Güzergâh alarmı: kayıtlı güzergâha uygun yeni ilan açılınca yalnızca uygulama içi
 * bildirim. İlanın kime ait olduğu veya ayrıntısı bildirime yazılmaz. İlanı açan
 * istek bekletilmez; hata ilan açmayı etkilemez.
 */
import { routeFit, type Shipment, type Trip } from '@yolla/core';
import type { Context } from './context.ts';
import type { Alarm } from './store.ts';

const MAX_REMEMBERED = 200;

/** Yol çizgisi arka planda beklenir; alınamazsa tahminle karar verilir. */
const ROAD_WAIT_MS = 60_000;

async function announce(
  ctx: Context,
  kind: Alarm['kind'],
  listing: { id: string; ownerId: string; open: () => boolean },
  fits: (alarm: Alarm) => Promise<boolean>,
) {
  const role = kind === 'trips' ? 'sender' : 'driver';
  const wanted = (a: Alarm) =>
    a.kind === kind &&
    a.userId !== listing.ownerId &&
    !a.notified.includes(listing.id) &&
    !ctx.inactive(a.userId) &&
    ctx.approved(a.userId, role) &&
    !ctx.blocked(a.userId, listing.ownerId);
  let changed = false;
  for (const alarm of ctx.db.alarms.filter(wanted)) {
    if (!(await fits(alarm))) continue;
    // Rota hesabı sürerken ilan kapanmış veya alarm silinmiş olabilir.
    if (!listing.open() || ctx.inactive(listing.ownerId) || !ctx.db.alarms.includes(alarm) || !wanted(alarm)) continue;
    alarm.notified = [...alarm.notified, listing.id].slice(-MAX_REMEMBERED);
    const route = `${alarm.from.label ?? 'başlangıç'} → ${alarm.to.label ?? 'varış'}`;
    ctx.inApp(
      alarm.userId,
      kind === 'trips' ? 'Güzergâhınıza uygun yeni yolculuk' : 'Güzergâhınıza uygun yeni gönderi ilanı',
      kind === 'trips'
        ? `${route} alarmınıza uyan bir yolculuk açıldı. Gönderinizde "Uygun sürücüleri bul" ile bakabilirsiniz.`
        : `${route} alarmınıza uyan bir gönderi ilanı açıldı. Yolculuk ekleyip "Uygun gönderileri bul" ile teklif gönderebilirsiniz.`,
    );
    changed = true;
  }
  if (changed) await ctx.store.save();
}

const background = (work: Promise<void>) =>
  void work.catch((e) => console.error('Güzergâh alarmı işlenemedi', e instanceof Error ? e.message : e));

export function announceTrip(ctx: Context, trip: Trip) {
  if (!ctx.db.alarms.some((a) => a.kind === 'trips')) return;
  const open = () => trip.status === 'active' && Date.parse(trip.departAt) > Date.now() && ctx.approved(trip.driverId, 'driver');
  const route = { points: [trip.origin, ...trip.stops, trip.destination], maxDetourKm: trip.maxDetourKm };
  background(
    announce(ctx, 'trips', { id: trip.id, ownerId: trip.driverId, open }, async (a) =>
      (await routeFit(route, a.from, a.to, ctx.routing, await ctx.tripRoad(trip, ROAD_WAIT_MS))).ok,
    ),
  );
}

export function announceShipment(ctx: Context, shipment: Shipment) {
  if (!ctx.db.alarms.some((a) => a.kind === 'shipments')) return;
  const open = () => shipment.status === 'open' && Date.parse(shipment.pickupTo) > Date.now();
  background(
    announce(ctx, 'shipments', { id: shipment.id, ownerId: shipment.senderId, open }, async (a) => {
      const road = await ctx.roads.path([a.from, a.to], { waitMs: ROAD_WAIT_MS });
      return (await routeFit({ points: [a.from, a.to], maxDetourKm: a.maxDetourKm }, shipment.pickup, shipment.dropoff, ctx.routing, road)).ok;
    }),
  );
}
