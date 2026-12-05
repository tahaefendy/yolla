import type { Fee } from './pricing.ts';

export interface Point {
  lat: number;
  lon: number;
  label?: string;
}

export interface Trip {
  id: string;
  driverId: string;
  origin: Point;
  destination: Point;
  stops: Point[];
  /** ISO 8601 */
  departAt: string;
  capacityKg: number;
  capacityLiters: number;
  maxDetourKm: number;
  status: 'active' | 'cancelled' | 'completed';
}

export interface Shipment {
  id: string;
  senderId: string;
  pickup: Point;
  dropoff: Point;
  pickupFrom: string;
  pickupTo: string;
  deliverBy: string;
  weightKg: number;
  volumeLiters: number;
  description: string;
  /** Gönderici yasaklı yük olmadığını beyan etti */
  prohibitedDeclaration: boolean;
  status: 'open' | 'matched' | 'delivered' | 'cancelled';
  photoId?: string;
  /** İlan açılırken hesaplanan taşıma ücreti (bkz. pricing.ts). Eski kayıtlarda yok. */
  fee?: Fee;
}
