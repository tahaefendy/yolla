/** Para her yerde kuruş cinsinden tam sayıdır; yalnızca gösterimde TL'ye çevrilir. */
const formatter = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });

export const formatTL = (kurus: number) => formatter.format(kurus / 100);

/**
 * "1.234,50", "1234,5", "1234.50", "250" → kuruş. Kayan nokta kullanılmaz.
 * Geçersizse anlaşılır bir hata fırlatır.
 */
export function parseTL(input: FormDataEntryValue | null): number {
  let s = String(input ?? '').replace(/\s|TL|₺/gi, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error('Tutarı TL olarak girin (ör. 250 veya 250,50).');
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

export interface WalletSummary {
  available: number;
  held: number;
  /** Kabul edilmiş teslimatlar için bloke taşıma ücreti. */
  escrow: number;
  pendingTopups: number;
}

export interface LedgerEntry {
  id: string;
  userId: string;
  amount: number;
  kind: 'topup' | 'withdrawal_hold' | 'withdrawal_release' | 'adjustment' | 'fee_hold' | 'fee_release' | 'fee_payout';
  ref: string;
  note?: string;
  at: string;
}

export interface Payment {
  id: string;
  userId: string;
  amount: number;
  provider: string;
  status: 'pending' | 'succeeded' | 'failed' | 'expired';
  createdAt: string;
  completedAt?: string;
}

export interface Withdrawal {
  id: string;
  userId: string;
  amount: number;
  iban: string;
  ibanLast4: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'paid';
  createdAt: string;
  review?: { byId: string; at: string; note: string };
  paid?: { byId: string; at: string; reference: string };
}

export interface Limits {
  minTopup: number;
  maxTopup: number;
  maxBalance: number;
  minWithdrawal: number;
  maxAdjustment: number;
}

export interface Provider {
  name: string;
  live: boolean;
}

export const ENTRY_KIND: Record<LedgerEntry['kind'], string> = {
  topup: 'Bakiye yükleme',
  withdrawal_hold: 'Çekim talebi (bloke)',
  withdrawal_release: 'Çekim iadesi',
  adjustment: 'Yönetici düzeltmesi',
  fee_hold: 'Taşıma ücreti (bloke)',
  fee_release: 'Taşıma ücreti iadesi',
  fee_payout: 'Taşıma ücreti kazancı',
};

export const PAYMENT_STATUS: Record<Payment['status'], string> = {
  pending: 'Sonuç bekleniyor',
  succeeded: 'Başarılı',
  failed: 'Başarısız',
  expired: 'Süresi doldu',
};

export const WITHDRAWAL_STATUS: Record<Withdrawal['status'], string> = {
  pending: 'Onay bekliyor',
  approved: 'Onaylandı, ödeme bekliyor',
  rejected: 'Reddedildi',
  cancelled: 'İptal edildi',
  paid: 'Ödendi',
};

/** Yalnızca kendi sitemiz içindeki göreli yola veya iyzico ödeme sayfasına yönlendirilir. */
export function safeRedirect(url: string): string {
  // Tarayıcı ters bölüyü "/" sayar ve sekme/satır sonunu atar: "/\evil.com" başka siteye giderdi.
  if (/^\/(?!\/)[!-[\]-~]*$/.test(url)) return url;
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && /(^|\.)iyzipay\.com$/.test(u.hostname)) return u.href;
  } catch {
    // aşağıdaki hataya düşer
  }
  throw new Error('Geçersiz ödeme adresi.');
}
