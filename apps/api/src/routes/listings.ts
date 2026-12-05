import { randomUUID } from 'node:crypto';
import { areaOf, CORRIDOR, evaluate, quoteFee, rankShipments, rankTrips, riskWarnings, type Fee, type Point, type Shipment, type Trip } from '@yolla/core';
import { announceShipment, announceTrip } from '../alarms.ts';
import { Binary, type Context, type Register } from '../context.ts';
import { demoShipments, demoTrips } from '../demo.ts';
import { imageType, PHOTO_BODY, readPhoto } from '../images.ts';
import { date, HttpError, num, point, str } from '../validate.ts';

const MAX_OPEN = 20;
const MAX_STOPS = 5;
/** Sürücüye eşleştirmede en çok bu kadar açık gönderi (en yakın alım zamanlılar) puanlanır. */
const MAX_SCANNED = 100;

export function listingRoutes(on: Register, ctx: Context) {
  const { db, config, log, ownShipment, ownTrip, blocked, inactive, used, parties, carried } = ctx;

  const stopList = (value: unknown): Point[] => {
    const stops = Array.isArray(value) ? value : [];
    if (stops.length > MAX_STOPS) throw new HttpError(400, `En fazla ${MAX_STOPS} durak`);
    return stops.map((s, i) => point(s, `stops[${i}]`));
  };

  /** Ücret sunucuda, yol sağlayıcısının mesafesiyle hesaplanır; istemcinin tutarı kabul edilmez. */
  async function quote(pickup: Point, dropoff: Point, weightKg: number, volumeLiters: number): Promise<Fee> {
    try {
      const [leg] = await ctx.routing.legs([pickup, dropoff]);
      return quoteFee(leg!.distanceKm, weightKg, volumeLiters);
    } catch (e) {
      console.error('Ücret hesaplanamadı', e instanceof Error ? e.message : e);
      throw new HttpError(502, 'Mesafe alınamadığı için ücret hesaplanamadı; daha sonra yeniden deneyin');
    }
  }

  const inTransit = (match: (o: { tripId: string; shipmentId: string }) => boolean) => db.offers.some((o) => carried(o) && match(o));
  const TRANSIT = 'Paket teslim alındı; iptali yalnızca yönetici yapabilir. Teklif kartından şikayet açın';

  on('GET', '/api/health', 'none', () => ({ ok: true, realShipments: config.realShipments, escrow: ctx.escrow.required }));
  on('GET', '/api/corridor', 'none', () => CORRIDOR);

  on('POST', '/api/trips', 'driver', ({ body, user }) => {
    ctx.requireApproved(user!.id, 'driver');
    const stops = stopList(body.stops);
    const open = db.trips.filter((t) => t.driverId === user!.id && t.status === 'active' && Date.parse(t.departAt) > Date.now());
    if (open.length >= MAX_OPEN) throw new HttpError(409, `En fazla ${MAX_OPEN} aktif yolculuk olabilir`);
    const departAt = date(body.departAt, 'departAt');
    if (Date.parse(departAt) < Date.now()) throw new HttpError(400, 'Çıkış zamanı geçmişte');
    const trip: Trip = {
      id: randomUUID(),
      driverId: user!.id,
      origin: point(body.origin, 'origin'),
      destination: point(body.destination, 'destination'),
      stops,
      departAt,
      capacityKg: num(body.capacityKg, 'capacityKg', 0.1, 100),
      capacityLiters: num(body.capacityLiters, 'capacityLiters', 1, 1000),
      maxDetourKm: num(body.maxDetourKm, 'maxDetourKm', 0, 100),
      status: 'active',
    };
    const vehicle = user!.vehicle;
    if (vehicle && (trip.capacityKg > vehicle.capacityKg || trip.capacityLiters > vehicle.capacityLiters)) {
      throw new HttpError(400, `Araç profilinizdeki kapasite aşılıyor (en çok ${vehicle.capacityKg} kg, ${vehicle.capacityLiters} L)`);
    }
    db.trips.push(trip);
    log(user!.id, 'trip.create', trip.id);
    // Yol çizgisi arka planda hazırlanır; ilk arama beklemesin.
    void ctx.tripRoad(trip);
    announceTrip(ctx, trip);
    return trip;
  });

  on('GET', '/api/trips/mine', 'driver', ({ user }) => db.trips.filter((t) => t.driverId === user!.id));

  /**
   * Ara durakları değiştirir. Kabul edilmiş her gönderi yeni güzergâhta da sapma ve zaman
   * koşullarını sağlamalıdır; sağlamıyorsa değişiklik yapılmaz.
   */
  on('POST', '/api/trips/:id/stops', 'driver', async ({ params, body, user }) => {
    const trip = ownTrip(params[0]!, user!);
    ctx.requireApproved(user!.id, 'driver');
    const stops = stopList(body.stops);
    const check = () => {
      if (trip.status !== 'active' || Date.parse(trip.departAt) <= Date.now()) {
        throw new HttpError(409, 'Duraklar yalnızca çıkış zamanı gelmemiş aktif yolculukta değiştirilebilir');
      }
      if (inTransit((o) => o.tripId === trip.id)) throw new HttpError(409, 'Teslim alınmış paket varken güzergâh değiştirilemez');
    };
    check();
    const before = JSON.stringify(trip.stops);
    const open = db.offers.filter((o) => o.tripId === trip.id && (o.status === 'pending' || o.status === 'accepted'));
    const next = { ...trip, stops };
    const road = await ctx.tripRoad(next);
    const results = new Map<string, Awaited<ReturnType<typeof evaluate>>>();
    for (const o of open) {
      const { shipment } = parties(o);
      const load = used(trip.id);
      if (o.status === 'accepted') {
        load.kg -= shipment.weightKg;
        load.liters -= shipment.volumeLiters;
      }
      results.set(o.id, await evaluate(ctx.effectiveTrip(next), { ...shipment, status: 'open' }, ctx.routing, load, road));
    }
    // Rota hesabı sürerken kabul, teslim alma veya başka bir değişiklik olmuş olabilir.
    ctx.requireApproved(user!.id, 'driver');
    check();
    if (JSON.stringify(trip.stops) !== before) throw new HttpError(409, 'Güzergâh bu arada değişti; yeniden deneyin');
    const accepted = db.offers.filter((o) => o.tripId === trip.id && o.status === 'accepted');
    for (const o of accepted) {
      const result = results.get(o.id);
      if (!result) throw new HttpError(409, 'Bu arada yeni bir kabul oldu; yeniden deneyin');
      if (!result.ok) throw new HttpError(409, `Kabul ettiğiniz gönderi bu duraklarla uymuyor: ${result.reason}`);
    }
    trip.stops = stops;
    for (const o of db.offers) {
      const result = results.get(o.id);
      if (result?.ok && (o.status === 'pending' || o.status === 'accepted')) o.match = result.match;
    }
    for (const o of accepted) {
      ctx.inApp(parties(o).shipment.senderId, 'Sürücünün güzergâhı güncellendi', 'Kabul edilen yolculukta ara duraklar değişti. Tahmini alım zamanını panelinizde görün.');
    }
    log(user!.id, 'trip.stops', trip.id);
    announceTrip(ctx, trip);
    return trip;
  });

  on('POST', '/api/trips/:id/cancel', 'driver', ({ params, user }) => {
    const trip = ownTrip(params[0]!, user!);
    if (trip.status !== 'active') throw new HttpError(409, 'Yolculuk aktif değil');
    if (inTransit((o) => o.tripId === trip.id)) throw new HttpError(409, TRANSIT);
    for (const o of db.offers) if (o.tripId === trip.id) ctx.markLateCancel(o);
    trip.status = 'cancelled';
    ctx.closeOffers(user!.id, (t) => t.id === trip.id);
    log(user!.id, 'trip.cancel', trip.id);
    return trip;
  });

  /** Kaydetmeden önce göndericiye gösterilen ücret. */
  on(
    'POST',
    '/api/quote',
    'sender',
    ({ body }) =>
      quote(point(body.pickup, 'pickup'), point(body.dropoff, 'dropoff'), num(body.weightKg, 'weightKg', 0.1, 100), num(body.volumeLiters, 'volumeLiters', 0.1, 1000)),
    { readOnly: true },
  );

  on('POST', '/api/shipments', 'sender', async ({ body, user }) => {
    const check = () => {
      ctx.requireApproved(user!.id, 'sender');
      const open = db.shipments.filter((s) => s.senderId === user!.id && s.status === 'open' && Date.parse(s.pickupTo) > Date.now());
      if (open.length >= MAX_OPEN) throw new HttpError(409, `En fazla ${MAX_OPEN} açık gönderi olabilir`);
    };
    check();
    if (body.prohibitedDeclaration !== true) throw new HttpError(400, 'Yasaklı yük beyanı gerekli');
    const pickupFrom = date(body.pickupFrom, 'pickupFrom');
    const pickupTo = date(body.pickupTo, 'pickupTo');
    const deliverBy = date(body.deliverBy, 'deliverBy');
    if (pickupTo <= pickupFrom || deliverBy <= pickupFrom || Date.parse(pickupTo) < Date.now()) {
      throw new HttpError(400, 'Zaman aralığı tutarsız');
    }
    const shipment: Shipment = {
      id: randomUUID(),
      senderId: user!.id,
      pickup: point(body.pickup, 'pickup'),
      dropoff: point(body.dropoff, 'dropoff'),
      pickupFrom,
      pickupTo,
      deliverBy,
      weightKg: num(body.weightKg, 'weightKg', 0.1, 100),
      volumeLiters: num(body.volumeLiters, 'volumeLiters', 0.1, 1000),
      description: str(body.description, 'description', 500),
      prohibitedDeclaration: true,
      status: 'open',
    };
    shipment.fee = await quote(shipment.pickup, shipment.dropoff, shipment.weightKg, shipment.volumeLiters);
    // Mesafe beklenirken hesap veya ilan sayısı değişmiş olabilir.
    if (user!.deletedAt || user!.suspended) throw new HttpError(403, 'Hesap kapalı');
    check();
    db.shipments.push(shipment);
    log(user!.id, 'shipment.create', shipment.id);
    const warnings = riskWarnings(shipment.description);
    if (warnings.length) log(user!.id, 'shipment.risk', shipment.id, warnings.map((w) => w.category).join(', '));
    announceShipment(ctx, shipment);
    return shipment;
  });

  on('GET', '/api/shipments/mine', 'sender', ({ user }) => db.shipments.filter((s) => s.senderId === user!.id));

  on('POST', '/api/shipments/:id/cancel', 'sender', ({ params, user }) => {
    const shipment = ownShipment(params[0]!, user!);
    if (shipment.status !== 'open' && shipment.status !== 'matched') throw new HttpError(409, 'Gönderi kapatılamaz');
    if (inTransit((o) => o.shipmentId === shipment.id)) throw new HttpError(409, TRANSIT);
    ctx.closeOffers(user!.id, (_, s) => s.id === shipment.id);
    shipment.status = 'cancelled';
    log(user!.id, 'shipment.cancel', shipment.id);
    return shipment;
  });

  on(
    'POST',
    '/api/shipments/:id/photo',
    'sender',
    async ({ params, body, user }) => {
      const shipment = ownShipment(params[0]!, user!);
      ctx.requireApproved(user!.id, 'sender');
      if (shipment.status !== 'open') throw new HttpError(409, 'Fotoğraf yalnızca açık gönderiye eklenir');
      const bytes = readPhoto(body.data);
      const photoId = randomUUID();
      await ctx.blobs.put(photoId, bytes);
      // Yazım sürerken gönderi kapanmış veya hesap silinmiş olabilir; sahipsiz fotoğraf kalmasın.
      if (shipment.status !== 'open' || user!.deletedAt || user!.suspended) {
        await ctx.blobs.remove(photoId);
        throw new HttpError(409, 'Gönderinin durumu bu arada değişti');
      }
      const previous = shipment.photoId;
      shipment.photoId = photoId;
      if (previous) await ctx.blobs.remove(previous);
      log(user!.id, 'shipment.photo', shipment.id);
      return shipment;
    },
    { maxBody: PHOTO_BODY },
  );

  on('GET', '/api/shipments/:id/photo', 'user', async ({ params, user }) => {
    const shipment = db.shipments.find((s) => s.id === params[0]);
    const allowed =
      shipment &&
      (shipment.senderId === user!.id ||
        user!.roles.includes('admin') ||
        db.offers.some(
          (o) =>
            o.shipmentId === shipment.id &&
            // Sürücünün kendi gönderdiği teklif, gönderici kabul edene kadar fotoğrafı açmaz.
            ((o.status === 'pending' && o.initiator !== 'driver') || o.status === 'accepted' || o.status === 'delivered') &&
            ctx.parties(o).trip.driverId === user!.id,
        ));
    const bytes = allowed && shipment.photoId ? await ctx.blobs.get(shipment.photoId) : null;
    if (!bytes) throw new HttpError(404, 'Fotoğraf bulunamadı');
    return new Binary(imageType(bytes), bytes);
  });

  on('GET', '/api/shipments/:id/matches', 'sender', async ({ params, user }) => {
    const s = ownShipment(params[0]!, user!);
    // Gönderi açıldıktan sonra onay düşmüş olabilir (yeniden başvuru, ret).
    ctx.requireApproved(user!.id, 'sender');
    if (s.status === 'open') await demoTrips(ctx, s);
    const trips = db.trips.filter(
      (t) => Date.parse(t.departAt) > Date.now() && !blocked(user!.id, t.driverId) && !inactive(t.driverId) && ctx.approved(t.driverId, 'driver'),
    );
    // Yola çıkışı alım aralığından sonra olanlar için yol sorulmaz.
    const timely = trips.filter((t) => t.status === 'active' && Date.parse(t.departAt) <= Date.parse(s.pickupTo));
    const roads = await Promise.all(timely.map((t) => ctx.tripRoad(t, 8_000)));
    const matches = await rankTrips(
      s,
      timely.map((trip, i) => ({ trip: ctx.effectiveTrip(trip), used: used(trip.id), road: roads[i] })),
      ctx.routing,
    );
    // İletişim bilgisi yok: göndericiye yalnızca seçim için gereken özet verilir.
    return matches.map((m) => {
      const t = trips.find((x) => x.id === m.tripId)!;
      return {
        ...m,
        trip: { origin: t.origin, stops: t.stops, destination: t.destination, departAt: t.departAt },
        driverName: ctx.userById(t.driverId)!.name,
        driverTrust: ctx.trust(t.driverId, 'driver'),
        vehicle: ctx.userById(t.driverId)!.vehicle?.type,
      };
    });
  });

  /**
   * Sürücünün yolculuğuna uyan açık gönderiler. Kabulden önce alım ve teslim yeri yalnızca
   * il / ilçe olarak verilir; iletişim, tam nokta ve fotoğraf yoktur.
   */
  on('GET', '/api/trips/:id/matches', 'driver', async ({ params, user }) => {
    const trip = ownTrip(params[0]!, user!);
    ctx.requireApproved(user!.id, 'driver');
    if (trip.status !== 'active' || Date.parse(trip.departAt) <= Date.now()) return [];
    await demoShipments(ctx, trip);
    const eligible = (s: Shipment) =>
      s.status === 'open' &&
      Date.parse(s.pickupTo) > Date.now() &&
      !blocked(user!.id, s.senderId) &&
      !inactive(s.senderId) &&
      ctx.approved(s.senderId, 'sender');
    const road = await ctx.tripRoad(trip, 8_000);
    const shipments = db.shipments
      .filter((s) => eligible(s) && Date.parse(s.pickupTo) >= Date.parse(trip.departAt))
      .sort((a, b) => a.pickupFrom.localeCompare(b.pickupFrom))
      .slice(0, MAX_SCANNED);
    const matches = await rankShipments(ctx.effectiveTrip(trip), shipments, ctx.routing, used(trip.id), road);
    // Hesap sürerken onay düşmüş veya ilan kapanmış olabilir.
    ctx.requireApproved(user!.id, 'driver');
    return matches.flatMap((m) => {
      const s = shipments.find((x) => x.id === m.shipmentId)!;
      if (!eligible(s)) return [];
      return [
        {
          ...m,
          shipment: {
            pickup: areaOf(s.pickup),
            dropoff: areaOf(s.dropoff),
            pickupFrom: s.pickupFrom,
            pickupTo: s.pickupTo,
            deliverBy: s.deliverBy,
            weightKg: s.weightKg,
            volumeLiters: s.volumeLiters,
            description: s.description,
            ...(s.fee ? { fee: s.fee } : {}),
          },
          senderName: ctx.userById(s.senderId)!.name,
          senderTrust: ctx.trust(s.senderId, 'sender'),
        },
      ];
    });
  });
}
