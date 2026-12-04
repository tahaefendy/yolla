import type { Match } from '../../../../packages/core/src/matching.ts';
import type { Point, Shipment, Trip } from '../../../../packages/core/src/types.ts';

export type { Match, Point, Shipment, Trip };

export interface User {
  id: string;
  email: string;
  name: string;
  roles: ('driver' | 'sender' | 'admin')[];
  verification: 'none' | 'pending' | 'approved' | 'rejected';
  verificationNote?: string;
  licenseExpired: boolean;
}

export interface Session {
  token: string;
  user: User;
}

type TripSummary = Pick<Trip, 'origin' | 'destination' | 'departAt'>;

export type RankedMatch = Match & { trip: TripSummary; driverName: string };

export interface Offer {
  id: string;
  tripId: string;
  shipmentId: string;
  match: Match;
  status: 'pending' | 'accepted' | 'rejected' | 'refused_on_sight' | 'delivered' | 'cancelled';
  side: 'driver' | 'sender';
  trip: TripSummary;
  shipment: Pick<Shipment, 'pickup' | 'dropoff' | 'weightKg' | 'volumeLiters' | 'description'> & { hasPhoto: boolean };
  counterpart: { id: string; name: string; email?: string; phone?: string };
  deliveryCode?: string;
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
}

const REASONS: Record<string, string> = {
  own_shipment: 'kendi gönderiniz',
  trip_inactive: 'yolculuk aktif değil',
  shipment_not_open: 'gönderi artık açık değil',
  missing_declaration: 'yasaklı yük beyanı eksik',
  over_weight: 'kalan ağırlık kapasitesi yetmiyor',
  over_volume: 'kalan hacim yetmiyor',
  over_detour: 'sapma sınırı aşılıyor',
  pickup_window: 'alım zaman aralığı tutmuyor',
  deadline: 'son teslim zamanına yetişmiyor',
};

export async function api<T>(path: string, body?: unknown, token?: string): Promise<T> {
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
