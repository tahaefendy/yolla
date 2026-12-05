/**
 * Bakiye defteri. Kurallar:
 * - Tutarlar kuruş cinsinden tam sayı.
 * - Bakiye = kullanıcının defter satırlarının toplamı; satırlar değişmez.
 * - Hiçbir satır kullanılabilir bakiyeyi eksiye düşüremez.
 * - Aynı (tür, referans) ikinci kez yazılamaz: aynı ödeme iki kez yüklenmez,
 *   aynı çekim talebi iki kez bloke edilmez veya iade edilmez.
 * - Taşıma ücreti: teklif başına en çok bir bloke; bloke ya iade edilir ya
 *   sürücüye geçer, ikisi birden olamaz. Platform komisyonu yoktur.
 * - Denetim ile yazım arasında await yok; tek API sürecinde eşzamanlı istekler
 *   araya giremez (bkz. postgres.ts: tek süreç varsayımı). Veritabanında ayrıca
 *   (kind, ref) tekil dizini ve değişmezlik tetikleyicisi vardır.
 */
import { randomUUID } from 'node:crypto';
import type { Data, LedgerEntry } from './store.ts';
import { HttpError } from './validate.ts';

/** Tek yükleme: 10 TL – 5.000 TL */
export const MIN_TOPUP = 1_000;
export const MAX_TOPUP = 500_000;
/** Bakiye (bekleyen yüklemeler dahil) üst sınırı: 20.000 TL */
export const MAX_BALANCE = 2_000_000;
/** Tek çekim: en az 50 TL */
export const MIN_WITHDRAWAL = 5_000;
/** Yöneticinin tek düzeltmesi en çok 10.000 TL */
export const MAX_ADJUSTMENT = 1_000_000;
export const MAX_PENDING_PAYMENTS = 3;
export const MAX_OPEN_WITHDRAWALS = 3;
/** Bekleyen ödeme bu süreden sonra sonuçsuzsa süresi dolmuş sayılır. */
export const PAYMENT_TTL_MS = 30 * 60_000;

export const LIMITS = {
  minTopup: MIN_TOPUP,
  maxTopup: MAX_TOPUP,
  maxBalance: MAX_BALANCE,
  minWithdrawal: MIN_WITHDRAWAL,
  maxAdjustment: MAX_ADJUSTMENT,
};

/** Kuruş cinsinden tam sayı; sınırlar dahil. */
export function kurus(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) {
    throw new HttpError(400, `Geçersiz tutar: ${field}`);
  }
  return v;
}

export const tl = (k: number) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

/** TR IBAN: 26 karakter, mod-97 denetimi. Hesabın gerçekten var olduğunu kanıtlamaz. */
export function normalizeIban(v: unknown): string {
  if (typeof v !== 'string') throw new HttpError(400, 'Geçersiz alan: iban');
  const iban = v.replace(/\s+/g, '').toUpperCase();
  if (!/^TR\d{24}$/.test(iban)) throw new HttpError(400, 'IBAN TR ile başlayan 26 karakter olmalı');
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const digits = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  if (rest !== 1) throw new HttpError(400, 'IBAN denetim basamakları tutmuyor');
  return iban;
}

export function createWallet(db: Data) {
  const balance = (userId: string) => db.ledger.reduce((sum, e) => (e.userId === userId ? sum + e.amount : sum), 0);
  /** Onay veya ödeme bekleyen çekim talepleri (tutarları bakiyeden zaten ayrılmıştır). */
  const held = (userId: string) =>
    db.withdrawals
      .filter((w) => w.userId === userId && (w.status === 'pending' || w.status === 'approved'))
      .reduce((sum, w) => sum + w.amount, 0);
  const pendingTopups = (userId: string) =>
    db.payments.filter((p) => p.userId === userId && p.status === 'pending').reduce((sum, p) => sum + p.amount, 0);

  function post(entry: Omit<LedgerEntry, 'id' | 'at'>): LedgerEntry {
    if (!Number.isSafeInteger(entry.amount) || entry.amount === 0) throw new HttpError(400, 'Geçersiz tutar');
    if (db.ledger.some((e) => e.kind === entry.kind && e.ref === entry.ref)) {
      throw new HttpError(409, 'Bu işlem zaten kaydedilmiş');
    }
    // Bir bloke yalnızca bir kez kapanır: iade edilmiş tutar sürücüye de geçemez (veya tersi).
    const closes: LedgerEntry['kind'][] = ['fee_release', 'fee_payout'];
    if (closes.includes(entry.kind)) {
      const hold = db.ledger.find((e) => e.kind === 'fee_hold' && e.ref === entry.ref);
      if (!hold || hold.amount !== -entry.amount || db.ledger.some((e) => closes.includes(e.kind) && e.ref === entry.ref)) {
        throw new HttpError(409, 'Bloke tutar bu işleme uygun değil');
      }
    }
    if (balance(entry.userId) + entry.amount < 0) throw new HttpError(409, 'Yetersiz bakiye');
    const row: LedgerEntry = { id: randomUUID(), at: new Date().toISOString(), ...entry };
    db.ledger.push(row);
    return row;
  }

  /** Kullanıcının gönderici olarak bloke edilmiş taşıma ücretleri (bakiyeden zaten ayrılmıştır). */
  const escrow = (userId: string) =>
    db.offers.reduce((sum, o) => {
      if (o.escrow?.status !== 'held') return sum;
      return db.shipments.find((s) => s.id === o.shipmentId)?.senderId === userId ? sum + o.escrow.amount : sum;
    }, 0);

  const summary = (userId: string) => ({
    available: balance(userId),
    held: held(userId),
    escrow: escrow(userId),
    pendingTopups: pendingTopups(userId),
  });

  /** Defter ile ödeme / çekim kayıtlarının birbirini tuttuğunu denetler; tutarsızlık listesi döner. */
  function audit() {
    const issues: string[] = [];
    const rows = (kind: LedgerEntry['kind'], ref: string) => db.ledger.filter((e) => e.kind === kind && e.ref === ref);
    for (const p of db.payments) {
      const credit = rows('topup', p.id);
      if (p.status === 'succeeded' && (credit.length !== 1 || credit[0]!.amount !== p.amount)) issues.push(`Ödeme ${p.id}: yükleme satırı tutmuyor`);
      if (p.status !== 'succeeded' && credit.length) issues.push(`Ödeme ${p.id}: başarısız ödeme için yükleme var`);
    }
    for (const w of db.withdrawals) {
      const hold = rows('withdrawal_hold', w.id);
      const release = rows('withdrawal_release', w.id);
      if (hold.length !== 1 || hold[0]!.amount !== -w.amount) issues.push(`Çekim ${w.id}: bloke satırı tutmuyor`);
      const released = w.status === 'rejected' || w.status === 'cancelled';
      if (released !== (release.length === 1) || release.length > 1) issues.push(`Çekim ${w.id}: iade satırı durumla tutmuyor`);
    }
    for (const o of db.offers) {
      const hold = rows('fee_hold', o.id);
      const release = rows('fee_release', o.id);
      const payout = rows('fee_payout', o.id);
      if (!o.escrow) {
        if (hold.length || release.length || payout.length) issues.push(`Teklif ${o.id}: ücret kaydı yokken ücret satırı var`);
        continue;
      }
      const { amount, status } = o.escrow;
      const senderId = db.shipments.find((s) => s.id === o.shipmentId)?.senderId;
      const driverId = db.trips.find((t) => t.id === o.tripId)?.driverId;
      const one = (list: LedgerEntry[], userId: string | undefined, value: number) =>
        list.length === 1 && list[0]!.userId === userId && list[0]!.amount === value;
      if (!one(hold, senderId, -amount)) issues.push(`Teklif ${o.id}: bloke satırı tutmuyor`);
      if (status === 'refunded' ? !one(release, senderId, amount) : release.length) issues.push(`Teklif ${o.id}: iade satırı durumla tutmuyor`);
      if (status === 'paid' ? !one(payout, driverId, amount) : payout.length) issues.push(`Teklif ${o.id}: ödeme satırı durumla tutmuyor`);
      if (status === 'held' && o.status !== 'accepted') issues.push(`Teklif ${o.id}: kapanmış teklifte bloke tutar kaldı`);
    }
    const offerIds = new Set(db.offers.map((o) => o.id));
    for (const e of db.ledger) if (e.kind.startsWith('fee_') && !offerIds.has(e.ref)) issues.push(`Satır ${e.id}: teklifi olmayan ücret satırı`);
    const users = new Set(db.ledger.map((e) => e.userId));
    for (const id of users) if (balance(id) < 0) issues.push(`Kullanıcı ${id}: bakiye eksi`);
    return issues;
  }

  return { balance, held, escrow, pendingTopups, post, summary, audit };
}

export type Wallet = ReturnType<typeof createWallet>;
