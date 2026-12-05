import { createHash, randomUUID } from 'node:crypto';
import { computeTrust, TRUST, type RoadProvider, type RoutingProvider, type Shipment, type Trip } from '@yolla/core';
import type { Blobs } from './blobs.ts';
import { createEscrow } from './escrow.ts';
import { sameIdentity, vault, type IdentityKeys, type Registry } from './identity.ts';
import type { Notifier } from './notify.ts';
import type { PaymentProvider } from './payments.ts';
import { createRoads } from './roads.ts';
import type { RepeatWindows } from './security.ts';
import type { Offer, Role, Store, User } from './store.ts';
import { HttpError } from './validate.ts';
import { createWallet } from './wallet.ts';

export interface Config {
  devMode: boolean;
  /** İzinler tamamlanana kadar false: iletişim paylaşımı ve teslim kapalı. */
  realShipments: boolean;
  adminEmail?: string;
  /** Yalnızca geliştirme: aramada uyan sahte test kayıtları üretilir (bkz. demo.ts). */
  demoSupply?: boolean;
  /** Yalnızca önünde güvenilen bir ters vekil varken true. */
  trustProxy?: boolean;
}

export interface Deps {
  store: Store;
  routing: RoutingProvider;
  /** Yol çizgisi (harita ve yol üzerinde eşleştirme); yol sunucusu yoksa boş. */
  road?: RoadProvider;
  /** Yol sunucusuna ardışık istekler arasındaki en kısa süre (paylaşılan deneme sunucusu için). */
  roadIntervalMs?: number;
  /** Harita yol isteğinin en uzun bekleyişi; vekilin 30 saniyelik sınırının altında kalmalı. */
  roadWaitMs?: number;
  config: Config;
  notifier: Notifier;
  blobs: Blobs;
  /** Kimlik verisi için 32 baytlık şifreleme anahtarı. */
  dataKey: Buffer;
  registry: Registry;
  /** Bakiye yükleme sağlayıcısı; yoksa yükleme kapalıdır. Test sağlayıcısı yalnızca devMode'da kabul edilir. */
  payments?: PaymentProvider;
  /** Aynı isteğin kopyalarını reddetme süreleri (varsayılan açık). false yalnızca testlerde. */
  repeatGuard?: RepeatWindows | false;
}

export type Body = Record<string, unknown>;
export interface Request {
  body: Body;
  params: string[];
  query: URLSearchParams;
  user: User | null;
  token: string | null;
  /** Hız sınırları için istemci adresi. */
  ip: string;
}
export type Handler = (c: Request) => Promise<unknown> | unknown;
export interface RouteOptions {
  maxBody?: number;
  /** Veri değiştirmeyen POST: depoya yazılmaz. */
  readOnly?: boolean;
}
export type Register = (
  method: 'GET' | 'POST',
  path: string,
  auth: 'none' | 'user' | Role,
  handler: Handler,
  options?: RouteOptions,
) => void;

/** JSON dışı yanıt. */
export class Binary {
  type: string;
  bytes: Buffer;
  constructor(type: string, bytes: Buffer) {
    this.type = type;
    this.bytes = bytes;
  }
}

export const MAX_ATTEMPTS = 5;
/** Kullanıcı başına saklanan uygulama içi bildirim sayısı. */
const MAX_NOTIFICATIONS = 100;

export function createContext(deps: Deps) {
  const db = deps.store.data;
  const v = vault(deps.dataKey);

  // Seri no özeti eklenmeden önceki kayıtlar: şifreli kimlikten bir kez hesaplanır,
  // sonraki kayıtta depoya yazılır. Anahtar uyuşmazsa kayıt olduğu gibi kalır.
  let unreadable = 0;
  for (const u of db.users) {
    if (!u.identity || u.identity.serialFingerprint) continue;
    try {
      u.identity.serialFingerprint = v.serialFingerprint(v.openPerson(u.identity.sealed).serialNo);
    } catch {
      unreadable++;
    }
  }
  if (unreadable) console.error(`${unreadable} kimlik kaydının seri no özeti hesaplanamadı (veri anahtarı farklı olabilir)`);

  const log = (userId: string | null, action: string, target: string, note?: string) =>
    void db.audit.push({ id: randomUUID(), at: new Date().toISOString(), userId, action, target, ...(note ? { note } : {}) });

  const userById = (id: string) => db.users.find((u) => u.id === id);
  /** Askıdaki ve silinmiş hesaplar eşleşmeye giremez. */
  const inactive = (id: string) => {
    const u = userById(id);
    return !u || Boolean(u.suspended || u.deletedAt);
  };

  /**
   * Bir T.C. kimlik no / seri no'yu "tutan" hesap. Yalnızca e-postası doğrulanmış,
   * silinmemiş ve başvurusu bekleyen ya da onaylı hesaplar tutar:
   * - Doğrulanmamış (48 saatlik) kayıtlar tutmaz; yoksa başkasının kimliği atılabilir
   *   e-postalarla kilitlenebilirdi. Çakışma e-posta doğrulanırken yeniden denetlenir.
   * - Reddedilen başvuru tutmaz (ör. yönetici sahte başvuruyu reddettiyse gerçek sahibi kaydolabilsin).
   * - Nüfus kaydıyla uyuşmayan bekleyen başvuru tutmaz: onaylanamaz, yalnızca reddedilebilir;
   *   başkasının numarasını yanlış adla girerek gerçek sahibini kilitleyemesin.
   * - Askıdaki hesap tutar: askıya alınan kişi yeni hesapla geri dönemesin.
   * - Silinen hesap tutmaz: saklanan şifreli kimlik yalnızca şikayet incelemesi içindir,
   *   yeniden kaydı engellemek için değil; teklifi olmayan hesapta zaten hiç kimlik kalmaz.
   */
  const holdsIdentity = (u: User) =>
    u.verified &&
    !u.deletedAt &&
    (u.identity?.status === 'approved' || (u.identity?.status === 'pending' && u.identity.registry !== 'mismatch'));
  const identityHolder = (keys: IdentityKeys, exceptId?: string) =>
    db.users.find((u) => u.id !== exceptId && holdsIdentity(u) && sameIdentity(keys, u.identity!));

  const licenseExpired = (u: User) =>
    Boolean(u.identity?.licenseExpiresAt && u.identity.licenseExpiresAt <= new Date().toISOString().slice(0, 10));
  /** Yönetici onayı olmadan ilan açılamaz ve eşleşmeye girilemez. */
  const approved = (id: string, role: 'driver' | 'sender') => {
    const u = userById(id);
    if (u?.identity?.status !== 'approved') return false;
    return role === 'sender' || Boolean(u.identity.licenseExpiresAt && !licenseExpired(u));
  };
  const requireApproved = (id: string, role: 'driver' | 'sender') => {
    if (!approved(id, role)) throw new HttpError(403, 'Kimlik doğrulaması onaylanmadan bu işlem yapılamaz');
  };

  /** Profil fotoğrafı sürümü: istemci önbelleği için; dosya kimliği dışarı verilmez. */
  const avatarVersion = (u: User) => (u.avatarId ? createHash('sha256').update(u.avatarId).digest('hex').slice(0, 16) : undefined);

  const publicUser = (u: User) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    roles: u.roles,
    verified: u.verified,
    suspended: Boolean(u.suspended),
    deleted: Boolean(u.deletedAt),
    verification: u.identity?.status ?? ('none' as const),
    verificationNote: u.identity?.status === 'rejected' ? u.identity.review?.note : undefined,
    licenseExpired: licenseExpired(u),
    ...(u.vehicle ? { vehicle: u.vehicle } : {}),
    ...(u.avatarId ? { avatar: avatarVersion(u) } : {}),
    ...(u.driverApplication
      ? {
          driverApplication: {
            status: u.driverApplication.status,
            submittedAt: u.driverApplication.submittedAt,
            ...(u.driverApplication.status === 'rejected' ? { note: u.driverApplication.review?.note } : {}),
          },
        }
      : {}),
  });

  /** Teklif geçmişi olan hesabın kimlik belgeleri olası inceleme için silinmez. */
  const hasOffers = (id: string) =>
    db.offers.some((o) => {
      const { trip, shipment } = parties(o);
      return trip.driverId === id || shipment.senderId === id;
    });

  const parties = (o: Offer) => ({
    trip: db.trips.find((t) => t.id === o.tripId)!,
    shipment: db.shipments.find((s) => s.id === o.shipmentId)!,
  });

  // Nesne düzeyinde erişim: başkasının kaydı "yok" gibi görünür.
  const ownShipment = (id: string, u: User): Shipment => {
    const s = db.shipments.find((x) => x.id === id && x.senderId === u.id);
    if (!s) throw new HttpError(404, 'Gönderi bulunamadı');
    return s;
  };
  const ownTrip = (id: string, u: User): Trip => {
    const t = db.trips.find((x) => x.id === id && x.driverId === u.id);
    if (!t) throw new HttpError(404, 'Yolculuk bulunamadı');
    return t;
  };
  const ownOffer = (id: string, u: User) => {
    const offer = db.offers.find((o) => o.id === id);
    if (offer) {
      const { trip, shipment } = parties(offer);
      const side: 'driver' | 'sender' | null =
        trip.driverId === u.id ? 'driver' : shipment.senderId === u.id ? 'sender' : null;
      if (side) return { offer, trip, shipment, side };
    }
    throw new HttpError(404, 'Teklif bulunamadı');
  };

  const blocked = (a: string, b: string) =>
    db.blocks.some((x) => (x.byId === a && x.blockedId === b) || (x.byId === b && x.blockedId === a));

  const used = (tripId: string) =>
    db.offers
      .filter((o) => o.tripId === tripId && o.status === 'accepted')
      .reduce(
        (sum, o) => {
          const s = parties(o).shipment;
          return { kg: sum.kg + s.weightKg, liters: sum.liters + s.volumeLiters };
        },
        { kg: 0, liters: 0 },
      );

  /** Yalnızca uygulama içi bildirim. Metinlere iletişim bilgisi, kod veya bağlantı anahtarı konmaz. */
  const inApp = (userId: string, title: string, text: string, ref?: string) => {
    const u = userById(userId);
    if (!u || u.deletedAt) return;
    if (ref && db.notifications.some((n) => n.userId === userId && n.ref === ref && n.title === title && !n.readAt)) return;
    db.notifications.push({ id: randomUUID(), userId, title, text, at: new Date().toISOString(), ...(ref ? { ref } : {}) });
    const mine = db.notifications.filter((n) => n.userId === userId);
    if (mine.length > MAX_NOTIFICATIONS) {
      const old = new Set(mine.slice(0, mine.length - MAX_NOTIFICATIONS));
      db.notifications = db.notifications.filter((n) => !old.has(n));
    }
  };

  /** Uygulama içi bildirim ve e-posta / mobil bildirim. İstek bekletilmez. */
  const notify = (userId: string, title: string, text: string) => {
    const u = userById(userId);
    if (!u || u.deletedAt) return;
    inApp(userId, title, text);
    const failed = (e: unknown) => console.error('Bildirim gönderilemedi', e);
    deps.notifier.mail(u.email, title, text).catch(failed);
    if (u.pushTokens?.length) deps.notifier.push(u.pushTokens, title, text).catch(failed);
  };

  /** Yönetici kuyruğuna düşen iş için uygulama içi haber; aynı kayıt için okunmamış ikinci bildirim yazılmaz. */
  const notifyAdmins = (title: string, text: string, ref: string) => {
    for (const u of db.users) if (u.roles.includes('admin')) inApp(u.id, title, text, ref);
  };

  const roads = createRoads(deps.road, deps.roadIntervalMs);
  /** Yolculuğun ara duraklarıyla birlikte yol çizgisi; alınamazsa undefined. */
  const tripRoad = (t: Trip, waitMs?: number) => roads.path([t.origin, ...t.stops, t.destination], { waitMs });

  const wallet = createWallet(db);
  const escrow = createEscrow({ db, wallet, log, inApp, required: Boolean(deps.payments) || deps.config.realShipments });

  /**
   * Teklif kesinleşmiş mi (ücret gerekiyorsa gönderici ödemiş). Sürücüye tam alım / teslim
   * noktası ve paket fotoğrafı yalnızca bu durumda verilir; beklemede veya kapanmış teklifte verilmez.
   */
  const unlocked = (o: Offer) => o.status === 'accepted' || o.status === 'delivered';

  /** Teslim alınmış, henüz teslim edilmemiş paket. */
  const carried = (o: Offer) => o.status === 'accepted' && Boolean(o.pickedUpAt);

  /** Konum paylaşımını ve takip bağlantısını siler. */
  const stopTracking = (o: Offer) => {
    delete o.tracking;
    delete o.shareLink;
  };

  /**
   * Açık teklifleri kapatır; kabul edilmiş gönderi yeniden açılır, bloke ücret tamamen iade edilir.
   * Teslim alınmış paketin teklifi yalnızca `carried: true` (yöneticinin açık iptali) ile kapanır;
   * aksi halde açık kalır, konum paylaşımı durur ve karar yöneticiye kalır.
   */
  const closeOffers = (actorId: string, matches: (trip: Trip, shipment: Shipment) => boolean, options: { carried?: boolean } = {}) => {
    for (const o of db.offers) {
      if (o.status !== 'pending' && o.status !== 'accepted') continue;
      const { trip, shipment } = parties(o);
      if (!matches(trip, shipment)) continue;
      const inTransit = carried(o);
      if (inTransit && !options.carried) {
        stopTracking(o);
        for (const id of [trip.driverId, shipment.senderId]) {
          if (id !== actorId) inApp(id, 'Taşıma yönetici incelemesinde', 'Teslim alınmış bir paketle ilgili karar yöneticide. Konum paylaşımı durdu.');
        }
        continue;
      }
      // Paket sürücüdeyken iptal edilen gönderi kendiliğinden yeniden eşleşmeye açılmaz.
      if (o.status === 'accepted' && shipment.status === 'matched') shipment.status = inTransit ? 'cancelled' : 'open';
      o.status = 'cancelled';
      delete o.delivery;
      stopTracking(o);
      escrow.close(o, 'refunded', actorId);
      for (const id of [trip.driverId, shipment.senderId]) {
        if (id !== actorId) notify(id, 'Teklif iptal edildi', 'Bir teklifiniz iptal edildi. Ayrıntılar panelinizde.');
      }
    }
  };

  /** Teslimi kaydeder ve bloke ücreti sürücüye geçirir. Denetimler çağırandadır. */
  const completeDelivery = (o: Offer, actorId: string, admin?: { note: string }) => {
    const { shipment } = parties(o);
    escrow.close(o, 'paid', actorId, admin);
    o.status = 'delivered';
    o.delivery = { code: o.delivery?.code ?? '', attempts: o.delivery?.attempts ?? 0, deliveredAt: new Date().toISOString() };
    delete o.tracking;
    shipment.status = 'delivered';
  };

  /** Sürücünün kabul edilmiş teklifte vazgeçmesi alıma az kala ise güven puanına işlenir. */
  const markLateCancel = (o: Offer) => {
    if (o.status !== 'accepted' || o.lateCancelAt) return;
    if (Date.parse(o.match.pickupAt) - Date.now() < TRUST.lateCancelHours * 3_600_000) o.lateCancelAt = new Date().toISOString();
  };

  const trust = (userId: string, role: 'driver' | 'sender') => {
    const u = userById(userId);
    const since = Date.now() - TRUST.lateCancelDays * 86_400_000;
    let deliveries = 0;
    let lateCancels = 0;
    for (const o of db.offers) {
      if (o.status !== 'delivered' && !o.lateCancelAt) continue;
      const { trip, shipment } = parties(o);
      if ((role === 'driver' ? trip.driverId : shipment.senderId) !== userId) continue;
      if (o.status === 'delivered') deliveries++;
      if (role === 'driver' && o.lateCancelAt && Date.parse(o.lateCancelAt) > since) lateCancels++;
    }
    const ratings = db.ratings.filter((r) => r.forId === userId && r.forRole === role);
    return {
      ...computeTrust({
        approved: u?.identity?.status === 'approved',
        licenseValid: role === 'driver' && approved(userId, 'driver'),
        deliveries,
        lateCancels,
        ratingCount: ratings.length,
        ratingSum: ratings.reduce((sum, r) => sum + r.score, 0),
      }),
      // Kimin yazdığı gösterilmez; yöneticinin gizlediği yorum listeye girmez.
      comments: ratings
        .filter((r) => r.comment && !r.hidden)
        .slice(-3)
        .reverse()
        .map((r) => ({ score: r.score, comment: r.comment!, at: r.createdAt })),
    };
  };

  /** Eşleştirmede kullanılan yolculuk: kapasite araç profilini aşamaz. */
  const effectiveTrip = (t: Trip): Trip => {
    const v = userById(t.driverId)?.vehicle;
    return v ? { ...t, capacityKg: Math.min(t.capacityKg, v.capacityKg), capacityLiters: Math.min(t.capacityLiters, v.capacityLiters) } : t;
  };

  return {
    ...deps,
    roads,
    tripRoad,
    db,
    vault: v,
    wallet,
    escrow,
    inApp,
    unlocked,
    carried,
    stopTracking,
    completeDelivery,
    markLateCancel,
    trust,
    effectiveTrip,
    identityHolder,
    approved,
    requireApproved,
    log,
    userById,
    inactive,
    publicUser,
    avatarVersion,
    notifyAdmins,
    hasOffers,
    parties,
    ownShipment,
    ownTrip,
    ownOffer,
    blocked,
    used,
    notify,
    closeOffers,
  };
}

export type Context = ReturnType<typeof createContext>;
