import { randomUUID } from 'node:crypto';
import { CORRIDOR, rankTrips, type Shipment, type Trip } from '@yolla/core';
import { Binary, type Context, type Register } from '../context.ts';
import { sanitizeImage } from '../images.ts';
import { date, HttpError, num, point, str } from '../validate.ts';

const MAX_PHOTO = 2 * 1024 * 1024;
const MAX_OPEN = 20;

export function listingRoutes(on: Register, ctx: Context) {
  const { db, config, log, ownShipment, ownTrip, blocked, inactive, used } = ctx;

  on('GET', '/api/health', 'none', () => ({ ok: true, realShipments: config.realShipments }));
  on('GET', '/api/corridor', 'none', () => CORRIDOR);

  on('POST', '/api/trips', 'driver', ({ body, user }) => {
    ctx.requireApproved(user!.id, 'driver');
    const stops = Array.isArray(body.stops) ? body.stops : [];
    if (stops.length > 5) throw new HttpError(400, 'En fazla 5 durak');
    const open = db.trips.filter((t) => t.driverId === user!.id && t.status === 'active' && Date.parse(t.departAt) > Date.now());
    if (open.length >= MAX_OPEN) throw new HttpError(409, `En fazla ${MAX_OPEN} aktif yolculuk olabilir`);
    const departAt = date(body.departAt, 'departAt');
    if (Date.parse(departAt) < Date.now()) throw new HttpError(400, 'Çıkış zamanı geçmişte');
    const trip: Trip = {
      id: randomUUID(),
      driverId: user!.id,
      origin: point(body.origin, 'origin'),
      destination: point(body.destination, 'destination'),
      stops: stops.map((s, i) => point(s, `stops[${i}]`)),
      departAt,
      capacityKg: num(body.capacityKg, 'capacityKg', 0.1, 100),
      capacityLiters: num(body.capacityLiters, 'capacityLiters', 1, 1000),
      maxDetourKm: num(body.maxDetourKm, 'maxDetourKm', 0, 100),
      status: 'active',
    };
    db.trips.push(trip);
    log(user!.id, 'trip.create', trip.id);
    return trip;
  });

  on('GET', '/api/trips/mine', 'driver', ({ user }) => db.trips.filter((t) => t.driverId === user!.id));

  on('POST', '/api/trips/:id/cancel', 'driver', ({ params, user }) => {
    const trip = ownTrip(params[0]!, user!);
    if (trip.status !== 'active') throw new HttpError(409, 'Yolculuk aktif değil');
    trip.status = 'cancelled';
    ctx.closeOffers(user!.id, (t) => t.id === trip.id);
    log(user!.id, 'trip.cancel', trip.id);
    return trip;
  });

  on('POST', '/api/shipments', 'sender', ({ body, user }) => {
    ctx.requireApproved(user!.id, 'sender');
    if (body.prohibitedDeclaration !== true) throw new HttpError(400, 'Yasaklı yük beyanı gerekli');
    const open = db.shipments.filter((s) => s.senderId === user!.id && s.status === 'open' && Date.parse(s.pickupTo) > Date.now());
    if (open.length >= MAX_OPEN) throw new HttpError(409, `En fazla ${MAX_OPEN} açık gönderi olabilir`);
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
    db.shipments.push(shipment);
    log(user!.id, 'shipment.create', shipment.id);
    return shipment;
  });

  on('GET', '/api/shipments/mine', 'sender', ({ user }) => db.shipments.filter((s) => s.senderId === user!.id));

  on('POST', '/api/shipments/:id/cancel', 'sender', ({ params, user }) => {
    const shipment = ownShipment(params[0]!, user!);
    if (shipment.status !== 'open' && shipment.status !== 'matched') throw new HttpError(409, 'Gönderi kapatılamaz');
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
      if (shipment.status !== 'open') throw new HttpError(409, 'Fotoğraf yalnızca açık gönderiye eklenir');
      const raw = Buffer.from(str(body.data, 'data', Math.ceil(MAX_PHOTO / 3) * 4), 'base64');
      if (raw.length > MAX_PHOTO) throw new HttpError(413, 'Fotoğraf 2 MB sınırını aşıyor');
      const image = sanitizeImage(raw);
      if (!image) throw new HttpError(415, 'Yalnızca geçerli JPEG veya PNG yüklenebilir');
      const photoId = randomUUID();
      await ctx.blobs.put(photoId, image.bytes);
      const previous = shipment.photoId;
      shipment.photoId = photoId;
      if (previous) await ctx.blobs.remove(previous);
      log(user!.id, 'shipment.photo', shipment.id);
      return shipment;
    },
    { maxBody: 3 * 1024 * 1024 },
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
            (o.status === 'pending' || o.status === 'accepted' || o.status === 'delivered') &&
            ctx.parties(o).trip.driverId === user!.id,
        ));
    const bytes = allowed && shipment.photoId ? await ctx.blobs.get(shipment.photoId) : null;
    if (!bytes) throw new HttpError(404, 'Fotoğraf bulunamadı');
    return new Binary(bytes[0] === 0xff ? 'image/jpeg' : 'image/png', bytes);
  });

  on('GET', '/api/shipments/:id/matches', 'sender', async ({ params, user }) => {
    const s = ownShipment(params[0]!, user!);
    const trips = db.trips.filter(
      (t) => Date.parse(t.departAt) > Date.now() && !blocked(user!.id, t.driverId) && !inactive(t.driverId) && ctx.approved(t.driverId, 'driver'),
    );
    const matches = await rankTrips(s, trips.map((trip) => ({ trip, used: used(trip.id) })), ctx.routing);
    // İletişim bilgisi yok: göndericiye yalnızca seçim için gereken özet verilir.
    return matches.map((m) => {
      const t = trips.find((x) => x.id === m.tripId)!;
      return {
        ...m,
        trip: { origin: t.origin, destination: t.destination, departAt: t.departAt },
        driverName: ctx.userById(t.driverId)!.name,
      };
    });
  });
}
