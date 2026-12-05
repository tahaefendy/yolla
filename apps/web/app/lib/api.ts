import type { Match } from '../../../../packages/core/src/matching.ts';
import type { Fee } from '../../../../packages/core/src/pricing.ts';
import type { SizeId } from '../../../../packages/core/src/pricing.ts';
import type { TrustLevel, TrustSummary } from '../../../../packages/core/src/trust.ts';
import type { Point, Shipment, Trip } from '../../../../packages/core/src/types.ts';
import type { Vehicle, VehicleType } from '../../../../packages/core/src/vehicles.ts';

export type { Fee, Match, Point, Shipment, Trip, TrustSummary, Vehicle, VehicleType };

export interface User {
  id: string;
  email: string;
  name: string;
  roles: ('driver' | 'sender' | 'admin')[];
  verification: 'none' | 'pending' | 'approved' | 'rejected';
  verificationNote?: string;
  licenseExpired: boolean;
  vehicle?: Vehicle;
  /** Profil fotoğrafı sürümü; fotoğraf yoksa yok. */
  avatar?: string;
  /** Gönderici hesabının bekleyen veya reddedilen sürücü başvurusu. */
  driverApplication?: { status: 'pending' | 'rejected' | 'approved'; submittedAt: string; note?: string };
}

export interface Session {
  token: string;
  user: User;
}

type TripSummary = Pick<Trip, 'origin' | 'stops' | 'destination' | 'departAt'>;

/** Güven özeti ve son yorumlar (yazan kişi gösterilmez). */
export type Trust = TrustSummary & { comments: { score: number; comment: string; at: string }[] };

export type RankedMatch = Match & { trip: TripSummary; driverName: string; driverTrust: Trust; vehicle?: VehicleType };

/** Sürücünün yolculuğuna uyan açık gönderi. Alım ve teslim yeri il / ilçe düzeyindedir. */
export type DriverMatch = Match & {
  shipment: Pick<Shipment, 'pickup' | 'dropoff' | 'pickupFrom' | 'pickupTo' | 'deliverBy' | 'weightKg' | 'volumeLiters' | 'description' | 'fee'>;
  senderName: string;
  senderTrust: Trust;
};

interface Suggestion {
  trust: TrustLevel;
  detourKm: number;
  onRoute: boolean;
  onDate: boolean;
  size: SizeId;
}

/** Girişsiz öneri: yalnızca il / ilçe, gün, boyut, ücret ve güven seviyesi. */
export type TripSuggestion = Suggestion & { route: Point[]; date: string };
export type ShipmentSuggestion = Suggestion & { pickup: Point; dropoff: Point; pickupFrom: string; pickupTo: string; deliverBy: string; fee?: number };

export interface Suggestions {
  results: (TripSuggestion | ShipmentSuggestion)[];
  /** partial: bazı yollar alınamadı · none: yol sunucusu yok */
  roads: 'ok' | 'partial' | 'none';
}

export interface Escrow {
  amount: number;
  status: 'held' | 'paid' | 'refunded';
  note?: string;
}

export interface Position {
  lat: number;
  lon: number;
  at: string;
}

export interface OwnRating {
  score: number;
  comment?: string;
  hidden?: boolean;
}

export interface Offer {
  id: string;
  tripId: string;
  shipmentId: string;
  match: Match;
  status: 'pending' | 'accepted' | 'rejected' | 'refused_on_sight' | 'delivered' | 'cancelled';
  side: 'driver' | 'sender';
  /** Teklifi gönderen taraf; kabul veya ret karşı taraftadır. */
  initiator: 'driver' | 'sender';
  /** Sürücü gönderici teklifini kabul etti; gönderici ödeyip onaylayınca kesinleşir. */
  driverAcceptedAt?: string;
  trip: TripSummary;
  shipment: Pick<Shipment, 'pickup' | 'dropoff' | 'weightKg' | 'volumeLiters' | 'description' | 'fee'> & { hasPhoto: boolean };
  counterpart: { id: string; name: string; trust: Trust; vehicle?: VehicleType; email?: string; phone?: string; avatar?: string };
  deliveryCode?: string;
  escrow?: Escrow;
  proofs: { pickup: boolean; delivery: boolean };
  pickedUpAt?: string;
  tracking?: { startedAt: string; position?: Position };
  shareLink?: { createdAt: string; expiresAt: string };
  lateCancel?: boolean;
  myRating?: OwnRating;
  theirRating?: Omit<OwnRating, 'hidden'>;
}

export interface Notice {
  id: string;
  title: string;
  text: string;
  at: string;
  read: boolean;
}

export interface Alarm {
  id: string;
  kind: 'trips' | 'shipments';
  from: Point;
  to: Point;
  maxDetourKm: number;
  createdAt: string;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Sekme kapanınca oturum silinir.
const KEY = 'yolla.session';

export function readSession(): Session | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}

export function writeSession(s: Session | null) {
  if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
  else sessionStorage.removeItem(KEY);
  // Üst çubuk (ad, profil fotoğrafı) aynı sayfada da güncellensin.
  window.dispatchEvent(new Event('yolla:session'));
}

/** Sunucudan gelen güncel kullanıcıyı oturuma yazar; değişiklik yoksa dokunmaz. */
export function refreshSessionUser(user: User) {
  const s = readSession();
  if (s && s.user.id === user.id && JSON.stringify(s.user) !== JSON.stringify(user)) writeSession({ ...s, user });
}

const REASONS: Record<string, string> = {
  own_shipment: 'kendi gönderiniz',
  trip_inactive: 'yolculuk aktif değil',
  shipment_not_open: 'gönderi artık açık değil',
  missing_declaration: 'yasaklı yük beyanı eksik',
  over_weight: 'kalan ağırlık kapasitesi yetmiyor',
  over_volume: 'kalan hacim yetmiyor',
  over_detour: 'sapma sınırı aşılıyor',
  wrong_direction: 'güzergâhın ters yönünde',
  pickup_window: 'alım zaman aralığı tutmuyor',
  deadline: 'son teslim zamanına yetişmiyor',
};

/** Süren POST istekleri: çift tıklama veya yinelenen çağrı ikinci istek göndermez, aynı sonucu bekler. */
const inFlight = new Map<string, Promise<unknown>>();

export function api<T>(path: string, body?: unknown, token?: string): Promise<T> {
  if (body === undefined) return send<T>(path, body, token);
  const key = JSON.stringify([path, body, token]);
  let pending = inFlight.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = send<T>(path, body, token).finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}

async function send<T>(path: string, body?: unknown, token?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Bağlantı kurulamadı.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    const message: string = data?.error ?? 'Sunucuya ulaşılamadı.';
    throw new ApiError(res.status, message.replace(/: (\w+)$/, (all, r) => (REASONS[r] ? `: ${REASONS[r]}` : all)));
  }
  return data as T;
}

export const when = (iso: string) =>
  new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

export const place = (p: Point) => p.label ?? `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`;

export async function apiBlob(path: string, token: string): Promise<Blob> {
  const res = await fetch(`/api${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new ApiError(res.status, 'Fotoğraf alınamadı.');
  return res.blob();
}
