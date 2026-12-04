import { randomUUID } from 'node:crypto';
import { evaluate } from '@yolla/core';
import { MAX_ATTEMPTS, type Context, type Register } from '../context.ts';
import { sixDigits } from '../security.ts';
import type { Offer, User } from '../store.ts';
import { HttpError, str } from '../validate.ts';

export function offerRoutes(on: Register, ctx: Context) {
  const { db, config, log, ownShipment, ownOffer, parties, blocked, inactive, used, notify } = ctx;

  const view = (offer: Offer, u: User) => {
    const { trip, shipment, side } = ownOffer(offer.id, u);
    const other = ctx.userById(side === 'driver' ? shipment.senderId : trip.driverId)!;
    const open = config.realShipments && (offer.status === 'accepted' || offer.status === 'delivered');
    const { delivery, ...rest } = offer;
    return {
      ...rest,
      side,
      trip: { origin: trip.origin, destination: trip.destination, departAt: trip.departAt },
      shipment: {
        pickup: shipment.pickup,
        dropoff: shipment.dropoff,
        weightKg: shipment.weightKg,
        volumeLiters: shipment.volumeLiters,
        description: shipment.description,
        hasPhoto: Boolean(shipment.photoId),
      },
      counterpart: { id: other.id, name: other.name, ...(open ? { email: other.email, phone: other.phone } : {}) },
      // Teslim kodunu yalnızca gönderici görür; alıcıya o iletir.
      ...(open && side === 'sender' && delivery ? { deliveryCode: delivery.code } : {}),
    };
  };

  on('POST', '/api/shipments/:id/offers', 'sender', async ({ params, body, user }) => {
    const s = ownShipment(params[0]!, user!);
    ctx.requireApproved(user!.id, 'sender');
    const trip = db.trips.find((t) => t.id === str(body.tripId, 'tripId', 64));
    if (!trip || blocked(user!.id, trip.driverId) || inactive(trip.driverId) || !ctx.approved(trip.driverId, 'driver') || Date.parse(trip.departAt) <= Date.now()) {
      throw new HttpError(404, 'Yolculuk bulunamadı');
    }
    const result = await evaluate(trip, s, ctx.routing, used(trip.id));
    if (!result.ok) throw new HttpError(409, `Uygun değil: ${result.reason}`);
    // Rota hesabı sürerken ilan kapanmış veya hesap askıya alınmış olabilir.
    if (trip.status !== 'active' || s.status !== 'open' || inactive(trip.driverId) || inactive(s.senderId)) {
      throw new HttpError(409, 'İlan artık uygun değil');
    }
    if (db.offers.some((o) => o.tripId === trip.id && o.shipmentId === s.id)) {
      throw new HttpError(409, 'Bu yolculuğa zaten teklif gönderildi');
    }
    const offer: Offer = {
      id: randomUUID(),
      tripId: trip.id,
      shipmentId: s.id,
      match: result.match,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    db.offers.push(offer);
    log(user!.id, 'offer.create', offer.id);
    notify(trip.driverId, 'Yeni teklif', 'Yolculuğunuz için yeni bir gönderi teklifi var.');
    return view(offer, user!);
  });

  on('GET', '/api/offers', 'user', ({ user }) =>
    db.offers
      .filter((o) => {
        const { trip, shipment } = parties(o);
        return trip.driverId === user!.id || shipment.senderId === user!.id;
      })
      .map((o) => view(o, user!)),
  );

  on('POST', '/api/offers/:id/decision', 'driver', async ({ params, body, user }) => {
    const { offer, trip, shipment, side } = ownOffer(params[0]!, user!);
    if (side !== 'driver') throw new HttpError(403, 'Yalnızca sürücü karar verebilir');
    if (typeof body.accept !== 'boolean') throw new HttpError(400, 'Geçersiz alan: accept');
    if (!body.accept) {
      if (offer.status !== 'pending') throw new HttpError(409, 'Teklif artık beklemede değil');
      offer.status = 'rejected';
    } else {
      if (blocked(trip.driverId, shipment.senderId)) throw new HttpError(409, 'Engellenmiş kullanıcı');
      if (Date.parse(trip.departAt) <= Date.now()) throw new HttpError(409, 'Yolculuğun çıkış zamanı geçmiş');
      ctx.requireApproved(trip.driverId, 'driver');
      ctx.requireApproved(shipment.senderId, 'sender');
      const result = await evaluate(trip, shipment, ctx.routing, used(trip.id));
      // Durum kontrolü await sonrasında: eşzamanlı iki kabul geçemez.
      if (offer.status !== 'pending') throw new HttpError(409, 'Teklif artık beklemede değil');
      if (shipment.status !== 'open') throw new HttpError(409, 'Gönderi artık açık değil');
      if (!result.ok) throw new HttpError(409, `Uygun değil: ${result.reason}`);
      const load = used(trip.id);
      if (load.kg + shipment.weightKg > trip.capacityKg || load.liters + shipment.volumeLiters > trip.capacityLiters) {
        throw new HttpError(409, 'Kapasite doldu');
      }
      offer.status = 'accepted';
      shipment.status = 'matched';
      if (config.realShipments) offer.delivery = { code: sixDigits(), attempts: 0 };
    }
    log(user!.id, `offer.${offer.status}`, offer.id);
    notify(
      shipment.senderId,
      offer.status === 'accepted' ? 'Teklifiniz kabul edildi' : 'Teklifiniz reddedildi',
      'Ayrıntılar panelinizde.',
    );
    return view(offer, user!);
  });

  on('POST', '/api/offers/:id/refuse', 'driver', ({ params, user }) => {
    const { offer, shipment, side } = ownOffer(params[0]!, user!);
    if (side !== 'driver') throw new HttpError(403, 'Yalnızca sürücü reddedebilir');
    if (offer.status !== 'accepted') throw new HttpError(409, 'Teklif kabul edilmiş durumda değil');
    offer.status = 'refused_on_sight';
    delete offer.delivery;
    shipment.status = 'open';
    log(user!.id, 'offer.refused_on_sight', offer.id);
    notify(shipment.senderId, 'Sürücü kabulden vazgeçti', 'Gönderiniz yeniden açık.');
    return view(offer, user!);
  });

  on('POST', '/api/offers/:id/deliver', 'driver', ({ params, body, user }) => {
    if (!config.realShipments) throw new HttpError(403, 'Gerçek gönderi henüz açık değil');
    const { offer, shipment, side } = ownOffer(params[0]!, user!);
    if (side !== 'driver') throw new HttpError(403, 'Teslimi sürücü onaylar');
    const d = offer.delivery;
    if (offer.status !== 'accepted' || !d) throw new HttpError(409, 'Teslim beklenmiyor');
    if (d.attempts >= MAX_ATTEMPTS) throw new HttpError(429, 'Deneme sınırı aşıldı');
    d.attempts++;
    if (str(body.code, 'code', 6, 6) !== d.code) {
      log(user!.id, 'delivery.bad_code', offer.id);
      throw new HttpError(400, 'Teslim kodu hatalı');
    }
    d.deliveredAt = new Date().toISOString();
    offer.status = 'delivered';
    shipment.status = 'delivered';
    log(user!.id, 'delivery.confirmed', offer.id);
    notify(shipment.senderId, 'Teslim onaylandı', 'Gönderiniz teslim edildi olarak kaydedildi.');
    return view(offer, user!);
  });

  on('POST', '/api/offers/:id/complaints', 'user', ({ params, body, user }) => {
    const { offer } = ownOffer(params[0]!, user!);
    if (db.complaints.filter((c) => c.offerId === offer.id && c.byId === user!.id).length >= 5) {
      throw new HttpError(409, 'Bu teklif için şikayet sınırına ulaşıldı');
    }
    const complaint = {
      id: randomUUID(),
      byId: user!.id,
      offerId: offer.id,
      text: str(body.text, 'text', 2000),
      createdAt: new Date().toISOString(),
    };
    db.complaints.push(complaint);
    log(user!.id, 'complaint.create', complaint.id);
    return complaint;
  });

  on('POST', '/api/offers/:id/block', 'user', ({ params, user }) => {
    const { trip, shipment, side } = ownOffer(params[0]!, user!);
    const blockedId = side === 'driver' ? shipment.senderId : trip.driverId;
    if (!db.blocks.some((b) => b.byId === user!.id && b.blockedId === blockedId)) {
      db.blocks.push({ byId: user!.id, blockedId });
    }
    log(user!.id, 'user.block', blockedId);
    return { ok: true };
  });
}
