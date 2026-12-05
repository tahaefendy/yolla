import * as SecureStore from 'expo-secure-store';
import type { Match } from '../../../packages/core/src/matching.ts';
import type { Fee } from '../../../packages/core/src/pricing.ts';
import type { TrustSummary } from '../../../packages/core/src/trust.ts';
import type { Point, Shipment, Trip } from '../../../packages/core/src/types.ts';

export type { Fee, Point, Shipment, Trip, TrustSummary };

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:4000').replace(/\/$/, '');

export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'http://10.0.2.2:3000').replace(/\/$/, '');

export interface Me {
  verification: 'none' | 'pending' | 'approved' | 'rejected';
  verificationNote?: string;
  licenseExpired: boolean;
}

export interface Session {
  token: string;
  user: { id: string; email: string; name: string; roles: string[] };
}

type TripSummary = Pick<Trip, 'origin' | 'stops' | 'destination' | 'departAt'>;
export type RankedMatch = Match & { trip: TripSummary; driverName: string; driverTrust: TrustSummary };

export interface Offer {
  id: string;
  tripId: string;
  shipmentId: string;
  match: Match;
  status: 'pending' | 'accepted' | 'rejected' | 'refused_on_sight' | 'delivered' | 'cancelled';
  side: 'driver' | 'sender';
  /** Teklifi gönderen taraf; eski sunucuda yok (gönderici). */
  initiator?: 'driver' | 'sender';
  /** Sürücü kabul etti; gönderici ödeyip onaylayınca kesinleşir. */
  driverAcceptedAt?: string;
  trip: TripSummary;
  shipment: Pick<Shipment, 'pickup' | 'dropoff' | 'weightKg' | 'volumeLiters' | 'description' | 'fee'> & { hasPhoto: boolean };
  counterpart: { id: string; name: string; trust: TrustSummary; email?: string; phone?: string };
  deliveryCode?: string;
  escrow?: { amount: number; status: 'held' | 'paid' | 'refunded'; note?: string };
  proofs: { pickup: boolean; delivery: boolean };
  pickedUpAt?: string;
  myRating?: { score: number; comment?: string; hidden?: boolean };
  theirRating?: { score: number; comment?: string };
}

export interface Notice {
  id: string;
  title: string;
  text: string;
  at: string;
  read: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let onExpired = () => {};
export const setExpiredHandler = (handler: () => void) => {
  onExpired = handler;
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
    res = await fetch(`${API_URL}/api${path}`, {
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
    if (res.status === 401 && token) onExpired();
    throw new ApiError(res.status, data?.error ?? 'Sunucuya ulaşılamadı.');
  }
  return data as T;
}

// Oturum anahtarı cihazın şifreli deposunda tutulur.
const KEY = 'yolla.session';
export const loadSession = async (): Promise<Session | null> => {
  try {
    return JSON.parse((await SecureStore.getItemAsync(KEY)) ?? 'null');
  } catch {
    return null;
  }
};
export const saveSession = (s: Session | null) =>
  s ? SecureStore.setItemAsync(KEY, JSON.stringify(s)) : SecureStore.deleteItemAsync(KEY);

export const when = (iso: string) => {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** "GG.AA.YYYY SS:DD" (cihazın yerel saati) → ISO. */
export function parseWhen(text: string, field: string): string {
  const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})\s*$/.exec(text);
  if (m) {
    const [day, month, year, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number];
    const d = new Date(year, month - 1, day, hour, minute);
    if (d.getMonth() === month - 1 && d.getDate() === day && hour < 24 && minute < 60) return d.toISOString();
  }
  throw new Error(`${field}: tarih ve saat seçin.`);
}

export const parseNumber = (text: string, field: string) => {
  const n = Number(text.replace(',', '.'));
  if (!text.trim() || !Number.isFinite(n)) throw new Error(`${field}: sayı yazın.`);
  return n;
};

export const place = (p: Point) => p.label ?? `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`;

/** Kuruş → "1.234,50 TL". */
export const formatTL = (kurus: number) => {
  const [lira, cents] = (kurus / 100).toFixed(2).split('.') as [string, string];
  return `${lira.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${cents} TL`;
};
