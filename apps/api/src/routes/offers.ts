import { randomUUID } from 'node:crypto';
import { areaOf, evaluate, type Shipment, type Trip } from '@yolla/core';
import { Binary, MAX_ATTEMPTS, type Context, type Register } from '../context.ts';
import { imageType, PHOTO_BODY, readPhoto } from '../images.ts';
import { sixDigits } from '../security.ts';
import type { Offer, Rating, User } from '../store.ts';
import { HttpError, num, str } from '../validate.ts';
import { tl } from '../wallet.ts';

/** Bir yolculuktan gönderilip yanıt bekleyen sürücü teklifi sınırı (göndericilere toplu bildirim gitmesin). */
const MAX_PENDING_FROM_TRIP = 20;

export function offerRoutes(on: Register, ctx: Context) {
  const { db, config, log, ownShipment, ownTrip, ownOffer, parties, blocked, inactive, used, notify, inApp, carried } = ctx;

  /** Gizlenen yorum karşı tarafa gönderilmez; yazan kendi yorumunun gizlendiğini görür. */
  const ratingView = (r: Rating, own: boolean) => ({
    score: r.score,
    ...(r.comment && (own || !r.hidden) ? { comment: r.comment } : {}),
    ...(own && r.hidden ? { hidden: true } : {}),
  });

  /** Profil fotoğrafı yalnızca açık veya tamamlanmış teklifin karşı tarafına gösterilir (bkz. account.ts). */
  const avatarVisible = (offer: Offer, viewerId: string, otherId: string) =>
    Boolean(ctx.userById(otherId)?.avatarId) &&
    (offer.status === 'pending' || offer.status === 'accepted' || offer.status === 'delivered') &&
    !blocked(viewerId, otherId) &&
    !inactive(otherId);

  const view = (offer: Offer, u: User) => {
    const { trip, shipment, side } = ownOffer(offer.id, u);
    const other = ctx.userById(side === 'driver' ? shipment.senderId : trip.driverId)!;
    // İletişim bilgisi, teslim kodu ve konum, iki taraf da şu an onaylıyken görünür: kabulden
    // sonra yeniden başvuruya düşen veya sürücü belgesi süresi dolan hesapta kapanır.
    const open =
      config.realShipments &&
      (offer.status === 'accepted' || offer.status === 'delivered') &&
      ctx.approved(trip.driverId, 'driver') &&
      ctx.approved(shipment.senderId, 'sender');
    const { delivery, escrow, tracking, shareLink, proofs, lateCancelAt, initiator = 'sender', ...rest } = offer;
    // Teklifi sürücü gönderdiyse, gönderici kabul edene kadar tam nokta ve fotoğraf paylaşılmaz.
    const veiled = side === 'driver' && initiator === 'driver' && offer.status !== 'accepted' && offer.status !== 'delivered';
    const mine = db.ratings.find((r) => r.offerId === offer.id && r.byId === u.id);
    const theirs = db.ratings.find((r) => r.offerId === offer.id && r.forId === u.id);
    return {
      ...rest,
      initiator,
      side,
      trip: { origin: trip.origin, stops: trip.stops, destination: trip.destination, departAt: trip.departAt },
      shipment: {
        pickup: veiled ? areaOf(shipment.pickup) : shipment.pickup,
        dropoff: veiled ? areaOf(shipment.dropoff) : shipment.dropoff,
        weightKg: shipment.weightKg,
        volumeLiters: shipment.volumeLiters,
        description: shipment.description,
        hasPhoto: !veiled && Boolean(shipment.photoId),
        ...(shipment.fee ? { fee: shipment.fee } : {}),
      },
      counterpart: {
        id: other.id,
        name: other.name,
        trust: ctx.trust(other.id, side === 'driver' ? 'sender' : 'driver'),
        ...(side === 'sender' && other.vehicle ? { vehicle: other.vehicle.type } : {}),
        ...(open ? { email: other.email, phone: other.phone } : {}),
        ...(avatarVisible(offer, u.id, other.id) ? { avatar: ctx.avatarVersion(other) } : {}),
      },
      // Teslim kodunu yalnızca gönderici görür; alıcıya o iletir.
      ...(open && side === 'sender' && delivery ? { deliveryCode: delivery.code } : {}),
      // Yöneticinin hesap kimliği taraflara gönderilmez.
      ...(escrow ? { escrow: { amount: escrow.amount, status: escrow.status, ...(escrow.note ? { note: escrow.note } : {}) } } : {}),
      proofs: { pickup: Boolean(proofs?.pickup), delivery: Boolean(proofs?.delivery) },
      ...(tracking && (side === 'driver' || (open && !inactive(trip.driverId))) ? { tracking } : {}),
      ...(side === 'sender' && shareLink && Date.parse(shareLink.expiresAt) > Date.now()
        ? { shareLink: { createdAt: shareLink.createdAt, expiresAt: shareLink.expiresAt } }
        : {}),
      ...(side === 'driver' && lateCancelAt ? { lateCancel: true } : {}),
      ...(mine ? { myRating: ratingView(mine, true) } : {}),
      ...(theirs ? { theirRating: ratingView(theirs, false) } : {}),
    };
  };

  /** Karşı tarafın ilanına teklif verilebilir mi; engelli, askıdaki veya onaysızsa ilan "yok" gibi görünür. */
  const reachable = (viewer: User, ownerId: string, role: 'driver' | 'sender') =>
    !blocked(viewer.id, ownerId) && !inactive(ownerId) && ctx.approved(ownerId, role);

  /** İki yönün ortak teklif oluşturması. Aynı yolculuk-gönderi çiftine, yönü ne olursa olsun, tek teklif. */
  async function propose(trip: Trip, s: Shipment, initiator: 'driver' | 'sender', user: User) {
    const road = await ctx.tripRoad(trip);
    const result = await evaluate(ctx.effectiveTrip(trip), s, ctx.routing, used(trip.id), road);
    if (!result.ok) throw new HttpError(409, `Uygun değil: ${result.reason}`);
    // Rota hesabı sürerken ilan kapanmış, onay düşmüş veya hesap askıya alınmış olabilir.
    if (trip.status !== 'active' || s.status !== 'open' || inactive(trip.driverId) || inactive(s.senderId)) {
      throw new HttpError(409, 'İlan artık uygun değil');
    }
    if (blocked(trip.driverId, s.senderId)) throw new HttpError(409, 'Engellenmiş kullanıcı');
    ctx.requireApproved(trip.driverId, 'driver');
    ctx.requireApproved(s.senderId, 'sender');
    // Gönderici, ücretini karşılayamadığı teklifi gönderemez. Tutar burada ayrılmaz; ödeme anında yeniden denetlenir.
    if (initiator === 'sender' && !ctx.escrow.covers(s)) {
      throw new HttpError(
        409,
        `Bakiyeniz yetersiz: teklif göndermek için en az ${tl(s.fee!.amount)} gerekli, kullanılabilir bakiyeniz ${tl(ctx.wallet.balance(s.senderId))}. Bakiye yükleyin`,
      );
    }
    if (db.offers.some((o) => o.tripId === trip.id && o.shipmentId === s.id)) {
      throw new HttpError(409, 'Bu yolculuk ile gönderi arasında zaten bir teklif var');
    }
    const waiting = db.offers.filter((o) => o.tripId === trip.id && o.initiator === 'driver' && o.status === 'pending');
    if (initiator === 'driver' && waiting.length >= MAX_PENDING_FROM_TRIP) {
      throw new HttpError(409, `Bir yolculuk için en çok ${MAX_PENDING_FROM_TRIP} teklif yanıt bekleyebilir`);
    }
    const offer: Offer = {
      id: randomUUID(),
      tripId: trip.id,
      shipmentId: s.id,
      match: result.match,
      initiator,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    db.offers.push(offer);
    log(user.id, 'offer.create', offer.id, initiator === 'driver' ? 'sürücüden göndericiye' : 'göndericiden sürücüye');
    if (initiator === 'sender') notify(trip.driverId, 'Yeni teklif', 'Yolculuğunuz için yeni bir gönderi teklifi var.');
    else notify(s.senderId, 'Yeni sürücü teklifi', 'Bir sürücü gönderinizi taşımayı teklif etti. Panelinizden ödeyip kabul edin veya reddedin; kabul için bakiyeniz ücrete yetmelidir.');
    return view(offer, user);
  }

  on('POST', '/api/shipments/:id/offers', 'sender', ({ params, body, user }) => {
    const s = ownShipment(params[0]!, user!);
    ctx.requireApproved(user!.id, 'sender');
    const trip = db.trips.find((t) => t.id === str(body.tripId, 'tripId', 64));
    if (!trip || !reachable(user!, trip.driverId, 'driver') || Date.parse(trip.departAt) <= Date.now()) {
      throw new HttpError(404, 'Yolculuk bulunamadı');
    }
    return propose(trip, s, 'sender', user!);
  });

  /** Sürücünün bir gönderiye "ben taşırım" teklifi. */
  on('POST', '/api/trips/:id/offers', 'driver', ({ params, body, user }) => {
    const trip = ownTrip(params[0]!, user!);
    ctx.requireApproved(user!.id, 'driver');
    if (Date.parse(trip.departAt) <= Date.now()) throw new HttpError(409, 'Yolculuğun çıkış zamanı geçmiş');
    const s = db.shipments.find((x) => x.id === str(body.shipmentId, 'shipmentId', 64));
    if (!s || !reachable(user!, s.senderId, 'sender') || Date.parse(s.pickupTo) <= Date.now()) {
      throw new HttpError(404, 'Gönderi bulunamadı');
    }
    return propose(trip, s, 'driver', user!);
  });

  on('GET', '/api/offers', 'user', ({ user }) =>
    db.offers
      .filter((o) => {
        const { trip, shipment } = parties(o);
        return trip.driverId === user!.id || shipment.senderId === user!.id;
      })
      .map((o) => view(o, user!)),
  );

  /** Aynı gönderi için ödeme bekleyen diğer kabuller düşer; sürücüleri haber alır. */
  function dropOtherAcceptances(chosen: Offer, actorId: string) {
    for (const o of db.offers) {
      if (o === chosen || o.shipmentId !== chosen.shipmentId || o.status !== 'pending' || !o.driverAcceptedAt) continue;
      o.status = 'cancelled';
      log(actorId, 'offer.cancelled', o.id, 'gönderi başka sürücüyle kesinleşti');
      notify(parties(o).trip.driverId, 'Teklif kapandı', 'Gönderici bu gönderi için başka bir sürücüyle ilerledi. Ayrıntılar panelinizde.');
    }
  }

  /**
   * Kabul veya ret.
   * - Beklemedeki teklifte kararı teklifi alan taraf verir.
   * - Gönderici teklifini sürücü kabul edince teklif kesinleşmez: gönderici `accept: true` ile ödeyip
   *   onaylar veya `accept: false` ile vazgeçer; sürücü yalnızca kabulünü geri çekebilir.
   * - Ücret her iki yönde yalnızca göndericinin kendi işlemiyle bloke edilir.
   */
  on('POST', '/api/offers/:id/decision', 'user', async ({ params, body, user }) => {
    const { offer, trip, shipment, side } = ownOffer(params[0]!, user!);
    const initiator = offer.initiator ?? 'sender';
    const waiting = Boolean(offer.driverAcceptedAt);
    if (side === initiator && !waiting) throw new HttpError(403, `Yalnızca ${initiator === 'sender' ? 'sürücü' : 'gönderici'} karar verebilir`);
    if (!user!.roles.includes(side)) throw new HttpError(403, 'Yetki yok');
    if (typeof body.accept !== 'boolean') throw new HttpError(400, 'Geçersiz alan: accept');
    const ALREADY = 'Kabulünüz alındı; göndericinin ödemesi bekleniyor';
    if (!body.accept) {
      if (offer.status !== 'pending') throw new HttpError(409, 'Teklif artık beklemede değil');
      const gaveUp = waiting && side === 'sender';
      offer.status = gaveUp ? 'cancelled' : 'rejected';
      log(user!.id, `offer.${offer.status}`, offer.id, gaveUp ? 'gönderici ödemeden vazgeçti' : waiting ? 'sürücü kabulünü geri çekti' : undefined);
      if (gaveUp) notify(trip.driverId, 'Gönderici vazgeçti', 'Kabul ettiğiniz teklif ödeme yapılmadan kapatıldı.');
      else if (waiting) notify(shipment.senderId, 'Sürücü kabulünü geri çekti', 'Ücret alınmadı. Gönderiniz açık.');
      else notify(initiator === 'driver' ? trip.driverId : shipment.senderId, 'Teklifiniz reddedildi', 'Ayrıntılar panelinizde.');
      return view(offer, user!);
    }
    if (waiting && side === 'driver') throw new HttpError(409, ALREADY);
    if (blocked(trip.driverId, shipment.senderId)) throw new HttpError(409, 'Engellenmiş kullanıcı');
    if (Date.parse(trip.departAt) <= Date.now()) throw new HttpError(409, 'Yolculuğun çıkış zamanı geçmiş');
    ctx.requireApproved(trip.driverId, 'driver');
    ctx.requireApproved(shipment.senderId, 'sender');
    const stops = JSON.stringify(trip.stops);
    const road = await ctx.tripRoad(trip);
    const result = await evaluate(ctx.effectiveTrip(trip), shipment, ctx.routing, used(trip.id), road);
    // Durum kontrolü await sonrasında: eşzamanlı iki kabul geçemez.
    if (offer.status !== 'pending') throw new HttpError(409, 'Teklif artık beklemede değil');
    if (side === 'driver' && offer.driverAcceptedAt) throw new HttpError(409, ALREADY);
    if (shipment.status !== 'open') throw new HttpError(409, 'Gönderi artık açık değil');
    if (JSON.stringify(trip.stops) !== stops) throw new HttpError(409, 'Güzergâh bu arada değişti; yeniden deneyin');
    if (inactive(trip.driverId) || inactive(shipment.senderId)) throw new HttpError(409, 'Hesap kapalı');
    ctx.requireApproved(trip.driverId, 'driver');
    ctx.requireApproved(shipment.senderId, 'sender');
    // Yol üzerinde diye eşleşen teklif, yol bilgisi geçici olarak yokken tahminle reddedilmesin.
    if (!result.ok && offer.match.onRoute && ctx.roads.available && !road) {
      throw new HttpError(503, 'Yol bilgisi şu an alınamıyor; biraz sonra yeniden deneyin');
    }
    if (!result.ok) throw new HttpError(409, `Uygun değil: ${result.reason}`);
    if (blocked(trip.driverId, shipment.senderId)) throw new HttpError(409, 'Engellenmiş kullanıcı');
    if (trip.status !== 'active') throw new HttpError(409, 'Yolculuk artık aktif değil');
    if (Date.parse(trip.departAt) <= Date.now()) throw new HttpError(409, 'Yolculuğun çıkış zamanı geçmiş');
    const load = used(trip.id);
    const capacity = ctx.effectiveTrip(trip);
    if (load.kg + shipment.weightKg > capacity.capacityKg || load.liters + shipment.volumeLiters > capacity.capacityLiters) {
      throw new HttpError(409, 'Kapasite doldu');
    }
    if (side === 'driver' && ctx.escrow.needed(shipment)) {
      // Kesinleşmez: ücret göndericinin kendi onayıyla bloke edilir. Kapasite o anda yeniden denetlenir.
      offer.driverAcceptedAt = new Date().toISOString();
      offer.match = result.match;
      log(user!.id, 'offer.driver_accept', offer.id, 'ödeme bekleniyor');
      notify(shipment.senderId, 'Sürücü teklifinizi kabul etti', 'Eşleşmenin kesinleşmesi için panelinizden “Öde ve onayla” deyin. İsterseniz vazgeçebilirsiniz.');
      return view(offer, user!);
    }
    // Ücret bloke edilemezse kabul gerçekleşmez; buradan sonra bekleme yok.
    ctx.escrow.hold(offer, shipment, user!.id);
    offer.status = 'accepted';
    offer.match = result.match;
    shipment.status = 'matched';
    if (config.realShipments) offer.delivery = { code: sixDigits(), attempts: 0 };
    log(user!.id, 'offer.accepted', offer.id);
    if (waiting) notify(trip.driverId, 'Ödeme yapıldı: taşıma kesinleşti', 'Gönderici ödeyip onayladı. Ayrıntılar panelinizde.');
    else notify(initiator === 'driver' ? trip.driverId : shipment.senderId, 'Teklifiniz kabul edildi', 'Ayrıntılar panelinizde.');
    dropOtherAcceptances(offer, user!.id);
    return view(offer, user!);
  });

  on('POST', '/api/offers/:id/refuse', 'driver', ({ params, user }) => {
    const { offer, shipment, side } = ownOffer(params[0]!, user!);
    if (side !== 'driver') throw new HttpError(403, 'Yalnızca sürücü reddedebilir');
    if (offer.status !== 'accepted') throw new HttpError(409, 'Teklif kabul edilmiş durumda değil');
    if (carried(offer)) throw new HttpError(409, 'Paket teslim alındı; iptali yalnızca yönetici yapabilir. Şikayet açın');
    ctx.markLateCancel(offer);
    // Kesinti yok: bloke tutarın tamamı göndericiye döner.
    ctx.escrow.close(offer, 'refunded', user!.id);
    offer.status = 'refused_on_sight';
    delete offer.delivery;
    ctx.stopTracking(offer);
    shipment.status = 'open';
    log(user!.id, 'offer.refused_on_sight', offer.id, offer.lateCancelAt ? 'alıma 24 saatten az kala' : undefined);
    notify(shipment.senderId, 'Sürücü kabulden vazgeçti', 'Gönderiniz yeniden açık.');
    return view(offer, user!);
  });

  /** Teslimat aşaması: yalnızca gerçek gönderi açıkken, taşıyan sürücü ve iki taraf da onaylıyken. */
  const driving = (id: string, u: User, denied: string) => {
    if (!config.realShipments) throw new HttpError(403, 'Gerçek gönderi henüz açık değil');
    const found = ownOffer(id, u);
    if (found.side !== 'driver') throw new HttpError(403, denied);
    ctx.requireApproved(found.trip.driverId, 'driver');
    ctx.requireApproved(found.shipment.senderId, 'sender');
    return found;
  };

  const bothApproved = (offer: Offer) => {
    const { trip, shipment } = parties(offer);
    return !inactive(trip.driverId) && ctx.approved(trip.driverId, 'driver') && ctx.approved(shipment.senderId, 'sender');
  };

  /**
   * Fotoğraf yazılır; yazım sürerken durum değiştiyse fotoğraf silinir ve işlem yapılmaz.
   * `commit` denetimle aynı adımda çalışır: araya ikinci bir alım veya teslim giremez.
   */
  async function storeProof(bytes: Buffer, stillValid: () => boolean, commit: (photoId: string) => void): Promise<void> {
    const photoId = randomUUID();
    await ctx.blobs.put(photoId, bytes);
    if (!stillValid()) {
      await ctx.blobs.remove(photoId);
      throw new HttpError(409, 'Teklifin durumu bu arada değişti');
    }
    commit(photoId);
  }

  /** Alım kanıtı. Bundan sonra paketin iptali yalnızca yöneticidedir. */
  on(
    'POST',
    '/api/offers/:id/pickup',
    'driver',
    async ({ params, body, user }) => {
      const { offer, shipment } = driving(params[0]!, user!, 'Teslim almayı sürücü onaylar');
      const waiting = () => offer.status === 'accepted' && Boolean(offer.delivery) && !offer.pickedUpAt;
      if (!waiting()) throw new HttpError(409, 'Teslim alma beklenmiyor');
      await storeProof(readPhoto(body.data), () => waiting() && bothApproved(offer), (photoId) => {
        const at = new Date().toISOString();
        offer.proofs = { ...offer.proofs, pickup: { photoId, at } };
        offer.pickedUpAt = at;
      });
      log(user!.id, 'delivery.pickup', offer.id);
      inApp(shipment.senderId, 'Paketiniz teslim alındı', 'Sürücü alım fotoğrafını yükledi. Teslim kodunu yalnızca alıcıya iletin.');
      return view(offer, user!);
    },
    { maxBody: PHOTO_BODY },
  );

  /** Teslim: alıcının kodu ve teslim fotoğrafı birlikte istenir; bloke ücret sürücüye geçer. */
  on(
    'POST',
    '/api/offers/:id/deliver',
    'driver',
    async ({ params, body, user }) => {
      const { offer, shipment } = driving(params[0]!, user!, 'Teslimi sürücü onaylar');
      const d = offer.delivery;
      if (offer.status !== 'accepted' || !d) throw new HttpError(409, 'Teslim beklenmiyor');
      if (!offer.pickedUpAt) throw new HttpError(409, 'Önce paketi alım fotoğrafıyla teslim alın');
      if (d.attempts >= MAX_ATTEMPTS) throw new HttpError(429, 'Deneme sınırı aşıldı');
      const code = str(body.code, 'code', 6, 6);
      // Geçersiz fotoğraf kod denemesi harcamaz.
      const bytes = readPhoto(body.data);
      d.attempts++;
      if (code !== d.code) {
        log(user!.id, 'delivery.bad_code', offer.id);
        throw new HttpError(400, 'Teslim kodu hatalı');
      }
      await storeProof(bytes, () => offer.status === 'accepted' && offer.delivery === d && bothApproved(offer), (photoId) => {
        offer.proofs = { ...offer.proofs, delivery: { photoId, at: new Date().toISOString() } };
        ctx.completeDelivery(offer, user!.id);
      });
      log(user!.id, 'delivery.confirmed', offer.id);
      notify(shipment.senderId, 'Teslim onaylandı', 'Gönderiniz teslim edildi olarak kaydedildi.');
      inApp(shipment.senderId, 'Sürücüyü puanlayın', 'Teslimat tamamlandı. Sürücüyü panelinizden puanlayabilirsiniz.');
      inApp(user!.id, 'Göndericiyi puanlayın', 'Teslimat tamamlandı. Göndericiyi panelinizden puanlayabilirsiniz.');
      return view(offer, user!);
    },
    { maxBody: PHOTO_BODY },
  );

  // Kanıt fotoğrafları: yalnızca teklifin iki tarafı ve yönetici; başkasına "yok" gibi görünür.
  for (const kind of ['pickup', 'delivery'] as const) {
    on('GET', `/api/offers/:id/proofs/${kind}`, 'user', async ({ params, user }) => {
      const offer = db.offers.find((o) => o.id === params[0]);
      const parts = offer && parties(offer);
      const party = Boolean(parts && (parts.trip.driverId === user!.id || parts.shipment.senderId === user!.id));
      const proof = party || user!.roles.includes('admin') ? offer?.proofs?.[kind] : undefined;
      const bytes = proof ? await ctx.blobs.get(proof.photoId) : null;
      if (!bytes) throw new HttpError(404, 'Fotoğraf bulunamadı');
      if (!party) {
        log(user!.id, 'admin.proof.view', offer!.id, kind === 'pickup' ? 'alım fotoğrafı' : 'teslim fotoğrafı');
        await ctx.store.save();
      }
      return new Binary(imageType(bytes), bytes);
    });
  }

  /** Teslimden sonra iki taraf birbirini bir kez puanlar; değiştirilemez. */
  on('POST', '/api/offers/:id/rating', 'user', ({ params, body, user }) => {
    const { offer, trip, shipment, side } = ownOffer(params[0]!, user!);
    if (offer.status !== 'delivered') throw new HttpError(409, 'Puanlama teslimat tamamlandıktan sonra açılır');
    const score = num(body.score, 'score', 1, 5);
    if (!Number.isInteger(score)) throw new HttpError(400, 'Geçersiz alan: score');
    const comment = body.comment === undefined ? '' : str(body.comment, 'comment', 500, 0);
    if (db.ratings.some((r) => r.offerId === offer.id && r.byId === user!.id)) throw new HttpError(409, 'Bu teslimatı zaten puanladınız');
    const forId = side === 'driver' ? shipment.senderId : trip.driverId;
    const rating: Rating = {
      id: randomUUID(),
      offerId: offer.id,
      byId: user!.id,
      forId,
      forRole: side === 'driver' ? 'sender' : 'driver',
      score,
      ...(comment ? { comment } : {}),
      createdAt: new Date().toISOString(),
    };
    db.ratings.push(rating);
    log(user!.id, 'rating.create', rating.id);
    inApp(forId, 'Yeni puan aldınız', `Bir teslimat için 5 üzerinden ${score} puan aldınız.`);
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
