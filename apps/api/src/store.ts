/**
 * Geliştirme deposu: bellek + isteğe bağlı JSON dosyası.
 * Yayında PostgreSQL + PostGIS kullanılır (bkz. postgres.ts).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Match, Shipment, Trip } from '@yolla/core';

export type Role = 'driver' | 'sender' | 'admin';

export interface Identity {
  /** Şifreli kişisel bilgiler (bkz. identity.ts). */
  sealed: string;
  fingerprint: string;
  /** Belge türü → şifreli dosya kimliği */
  photos: Record<string, string>;
  licenseExpiresAt?: string;
  registry: 'match' | 'mismatch' | 'unavailable';
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  consentAt: string;
  review?: { byId: string; at: string; note: string };
}

export interface User {
  id: string;
  email: string;
  name: string;
  phone: string;
  roles: Role[];
  passwordHash: string;
  verified: boolean;
  suspended?: boolean;
  deletedAt?: string;
  identity?: Identity;
  pushTokens?: string[];
  reset?: { hash: string; expiresAt: number; attempts: number };
  code?: { hash: string; expiresAt: number; attempts: number };
}

export interface Offer {
  id: string;
  tripId: string;
  shipmentId: string;
  match: Match;
  status: 'pending' | 'accepted' | 'rejected' | 'refused_on_sight' | 'delivered' | 'cancelled';
  delivery?: { code: string; attempts: number; deliveredAt?: string };
  createdAt: string;
}

export interface Data {
  users: User[];
  sessions: { tokenHash: string; userId: string; expiresAt: number }[];
  trips: Trip[];
  shipments: Shipment[];
  offers: Offer[];
  complaints: {
    id: string;
    byId: string;
    offerId: string;
    text: string;
    createdAt: string;
    resolution?: { note: string; byId: string; at: string };
  }[];
  blocks: { byId: string; blockedId: string }[];
  preregistrations: { email: string; role: 'driver' | 'sender'; city: string; consentAt: string }[];
  audit: { id: string; at: string; userId: string | null; action: string; target: string }[];
}

const empty = (): Data => ({
  users: [],
  sessions: [],
  trips: [],
  shipments: [],
  offers: [],
  complaints: [],
  blocks: [],
  preregistrations: [],
  audit: [],
});

export interface Store {
  data: Data;
  /** Yanıt gönderilmeden önce beklenir; yazılamazsa istek hata döner. */
  save(): Promise<void>;
}

export function createStore(file?: string): Store {
  let data = empty();
  if (file) {
    try {
      data = { ...data, ...JSON.parse(readFileSync(file, 'utf8')) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
  return {
    data,
    async save() {
      if (!file) return;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
      renameSync(`${file}.tmp`, file);
    },
  };
}
