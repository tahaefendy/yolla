/**
 * Canlı konum ve alıcıya takip bağlantısı. Kurallar:
 * - Yalnızca gerçek gönderi açıkken ve paket sürücüdeyken (teslim alınmış, teslim edilmemiş).
 * - Konum, sürücü paylaşımı açıkça başlatırsa tarayıcıdan gelir; yalnızca son konum tutulur ve
 *   paylaşım durunca, teslimde veya teklif kapanınca silinir.
 * - Bağlantıyı gönderici oluşturur ve iptal eder. Anahtar tahmin edilemez, süresi dolar,
 *   sunucuda yalnızca özeti saklanır. Anahtar adreste # sonrasında taşınır ve API'ye istek
 *   gövdesinde gelir; sunucu ve vekil adres günlüklerine düşmez.
 * - Bağlantı yanıtında ad, telefon, adres, içerik, ücret veya kayıt kimliği yoktur.
 */
import type { Context, Register } from '../context.ts';
import { newToken, rateLimiter, sha256 } from '../security.ts';
import type { Offer, User } from '../store.ts';
import { HttpError, num, str } from '../validate.ts';
import { reason } from './admin.ts';

export const SHARE_TTL_MS = 72 * 3_600_000;
/** Teslimden sonra bağlantı en çok bu kadar daha "teslim edildi" gösterir. */
const AFTER_DELIVERY_MS = 24 * 3_600_000;
/** Bağlantıda bundan eski konum gösterilmez. */
const STALE_MS = 30 * 60_000;

export function trackingRoutes(on: Register, ctx: Context) {
  const { db, config, log, ownOffer, parties, inApp, carried, inactive, approved } = ctx;
  // Konum güncellemesi teklif başına dakikada en çok 20.
  const positionLimit = rateLimiter(20, 60_000);
  const trackLimit = rateLimiter(60, 60_000);

  const requireOpen = () => {
    if (!config.realShipments) throw new HttpError(403, 'Gerçek gönderi henüz açık değil');
  };
  const side = (id: string, u: User, wanted: 'driver' | 'sender') => {
    const found = ownOffer(id, u);
    if (found.side !== wanted) {
      throw new HttpError(403, wanted === 'driver' ? 'Konumu yalnızca sürücü paylaşır' : 'Bağlantıyı yalnızca gönderici yönetir');
    }
    return found;
  };
  const requireBoth = (offer: Offer) => {
    const { trip, shipment } = parties(offer);
    ctx.requireApproved(trip.driverId, 'driver');
    ctx.requireApproved(shipment.senderId, 'sender');
  };

  on('POST', '/api/offers/:id/tracking', 'driver', ({ params, body, user }) => {
    const { offer, shipment } = side(params[0]!, user!, 'driver');
    if (typeof body.share !== 'boolean') throw new HttpError(400, 'Geçersiz alan: share');
    if (!body.share) {
      // Paylaşımı durdurmak her durumda mümkündür.
      if (offer.tracking) {
        delete offer.tracking;
        log(user!.id, 'tracking.stop', offer.id);
        inApp(shipment.senderId, 'Konum paylaşımı durdu', 'Sürücü canlı konum paylaşımını kapattı.');
      }
      return { sharing: false };
    }
    requireOpen();
    requireBoth(offer);
    if (!carried(offer)) throw new HttpError(409, 'Konum yalnızca paket taşınırken paylaşılır');
    if (body.consent !== true) throw new HttpError(400, 'Konum paylaşımı için açık izin gerekli');
    if (!offer.tracking) {
      offer.tracking = { startedAt: new Date().toISOString() };
      log(user!.id, 'tracking.start', offer.id);
      inApp(shipment.senderId, 'Canlı konum paylaşılıyor', 'Sürücü taşıma sırasında konumunu paylaşmaya başladı.');
    }
    return { sharing: true };
  });

  on('POST', '/api/offers/:id/location', 'driver', ({ params, body, user }) => {
    const { offer } = side(params[0]!, user!, 'driver');
    requireOpen();
    requireBoth(offer);
    if (!carried(offer) || !offer.tracking) throw new HttpError(409, 'Konum paylaşımı açık değil');
    if (!positionLimit(offer.id)) throw new HttpError(429, 'Konum çok sık gönderiliyor');
    offer.tracking.position = {
      lat: num(body.lat, 'lat', 35.5, 42.5),
      lon: num(body.lon, 'lon', 25.5, 45),
      at: new Date().toISOString(),
    };
    return { ok: true };
  });

  on('POST', '/api/offers/:id/share-link', 'sender', ({ params, user }) => {
    const { offer } = side(params[0]!, user!, 'sender');
    requireOpen();
    requireBoth(offer);
    if (offer.status !== 'accepted') throw new HttpError(409, 'Takip bağlantısı yalnızca süren teslimat için oluşturulur');
    const token = newToken();
    // Yeni bağlantı eskisini geçersiz kılar.
    offer.shareLink = {
      tokenHash: sha256(token),
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SHARE_TTL_MS).toISOString(),
    };
    log(user!.id, 'tracking.link_create', offer.id);
    return { path: `/takip#${token}`, expiresAt: offer.shareLink.expiresAt };
  });

  on('POST', '/api/offers/:id/share-link/revoke', 'sender', ({ params, user }) => {
    const { offer } = side(params[0]!, user!, 'sender');
    if (offer.shareLink) {
      delete offer.shareLink;
      log(user!.id, 'tracking.link_revoke', offer.id);
    }
    return { ok: true };
  });

  /** Oturumsuz uç: yalnızca bağlantı anahtarıyla. Geçersiz, süresi dolmuş ve iptal edilmiş aynı yanıtı alır. */
  on(
    'POST',
    '/api/track',
    'none',
    ({ body, ip }) => {
      if (!trackLimit(ip)) throw new HttpError(429, 'Çok fazla istek');
      const hash = sha256(str(body.token, 'token', 100));
      const gone = new HttpError(404, 'Takip bağlantısı geçersiz, süresi dolmuş veya iptal edilmiş');
      const offer = config.realShipments ? db.offers.find((o) => o.shareLink?.tokenHash === hash) : undefined;
      if (!offer || Date.parse(offer.shareLink!.expiresAt) <= Date.now()) throw gone;
      const { trip, shipment } = parties(offer);
      const delivered = offer.status === 'delivered';
      if (!delivered && offer.status !== 'accepted') throw gone;
      const deliveredAt = offer.delivery?.deliveredAt;
      if (delivered && deliveredAt && Date.now() - Date.parse(deliveredAt) > AFTER_DELIVERY_MS) throw gone;
      const moving = carried(offer);
      const sharing =
        moving &&
        Boolean(offer.tracking) &&
        !inactive(trip.driverId) &&
        approved(trip.driverId, 'driver') &&
        approved(shipment.senderId, 'sender');
      const p = sharing ? offer.tracking!.position : undefined;
      const fresh = p && Date.now() - Date.parse(p.at) <= STALE_MS;
      return {
        stage: delivered ? 'delivered' : moving ? 'carrying' : 'waiting',
        sharing,
        // Yaklaşık 100 metreye yuvarlanır.
        ...(fresh ? { position: { lat: Math.round(p.lat * 1000) / 1000, lon: Math.round(p.lon * 1000) / 1000, at: p.at } } : {}),
        expiresAt: offer.shareLink!.expiresAt,
      };
    },
    { readOnly: true },
  );

  on('POST', '/api/admin/offers/:id/tracking/revoke', 'admin', ({ params, body, user }) => {
    const offer = db.offers.find((o) => o.id === params[0]);
    if (!offer) throw new HttpError(404, 'Teklif bulunamadı');
    const note = reason(body.note);
    if (!offer.tracking && !offer.shareLink) throw new HttpError(409, 'Kapatılacak konum paylaşımı veya bağlantı yok');
    ctx.stopTracking(offer);
    log(user!.id, 'admin.tracking.revoke', offer.id, note);
    const { trip, shipment } = parties(offer);
    for (const id of [trip.driverId, shipment.senderId]) inApp(id, 'Konum paylaşımı yönetici tarafından kapatıldı', `Gerekçe: ${note}`);
    return { ok: true };
  });
}
