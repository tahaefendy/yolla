import { randomUUID } from 'node:crypto';
import type { RoadProvider, RoutingProvider, Shipment, Trip } from '@yolla/core';
import type { Blobs } from './blobs.ts';
import { vault, type Registry } from './identity.ts';
import type { Notifier } from './notify.ts';
import type { Offer, Role, Store, User } from './store.ts';
import { HttpError } from './validate.ts';

export interface Config {
  devMode: boolean;
  /** İzinler tamamlanana kadar false: iletişim paylaşımı ve teslim kapalı. */
  realShipments: boolean;
  adminEmail?: string;
  /** Yalnızca önünde güvenilen bir ters vekil varken true. */
  trustProxy?: boolean;
}

export interface Deps {
  store: Store;
  routing: RoutingProvider;
  /** Haritadaki yol çizimi; yol sunucusu yoksa boş. */
  road?: RoadProvider;
  config: Config;
  notifier: Notifier;
  blobs: Blobs;
  /** Kimlik verisi için 32 baytlık şifreleme anahtarı. */
  dataKey: Buffer;
  registry: Registry;
}

export type Body = Record<string, unknown>;
export interface Request {
  body: Body;
  params: string[];
  query: URLSearchParams;
  user: User | null;
  token: string | null;
}
export type Handler = (c: Request) => Promise<unknown> | unknown;
export interface RouteOptions {
  maxBody?: number;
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

export function createContext(deps: Deps) {
  const db = deps.store.data;

  const log = (userId: string | null, action: string, target: string) =>
    void db.audit.push({ id: randomUUID(), at: new Date().toISOString(), userId, action, target });

  const userById = (id: string) => db.users.find((u) => u.id === id);
  /** Askıdaki ve silinmiş hesaplar eşleşmeye giremez. */
  const inactive = (id: string) => {
    const u = userById(id);
    return !u || Boolean(u.suspended || u.deletedAt);
  };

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

  /** Bildirim isteği bekletmez; metinlere iletişim bilgisi veya kod konmaz. */
  const notify = (userId: string, title: string, text: string) => {
    const u = userById(userId);
    if (!u || u.deletedAt) return;
    const failed = (e: unknown) => console.error('Bildirim gönderilemedi', e);
    deps.notifier.mail(u.email, title, text).catch(failed);
    if (u.pushTokens?.length) deps.notifier.push(u.pushTokens, title, text).catch(failed);
  };

  /** Açık teklifleri kapatır; kabul edilmiş gönderi yeniden açılır. */
  const closeOffers = (actorId: string, matches: (trip: Trip, shipment: Shipment) => boolean) => {
    for (const o of db.offers) {
      if (o.status !== 'pending' && o.status !== 'accepted') continue;
      const { trip, shipment } = parties(o);
      if (!matches(trip, shipment)) continue;
      if (o.status === 'accepted' && shipment.status === 'matched') shipment.status = 'open';
      o.status = 'cancelled';
      delete o.delivery;
      for (const id of [trip.driverId, shipment.senderId]) {
        if (id !== actorId) notify(id, 'Teklif iptal edildi', 'Bir teklifiniz iptal edildi. Ayrıntılar panelinizde.');
      }
    }
  };

  return {
    ...deps,
    db,
    vault: vault(deps.dataKey),
    approved,
    requireApproved,
    log,
    userById,
    inactive,
    publicUser,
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
