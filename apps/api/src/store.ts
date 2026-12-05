/**
 * Geliştirme deposu: bellek + isteğe bağlı JSON dosyası.
 * Yayında PostgreSQL + PostGIS kullanılır (bkz. postgres.ts).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Match, Point, Shipment, Trip, Vehicle } from '@yolla/core';

export type Role = 'driver' | 'sender' | 'admin';

export interface Identity {
  /** Şifreli kişisel bilgiler (bkz. identity.ts). */
  sealed: string;
  /** T.C. kimlik numarasının anahtarlı özeti (HMAC); numarayı açmadan karşılaştırma için. */
  fingerprint: string;
  /** Kimlik kartı seri numarasının anahtarlı özeti. Eski kayıtlarda açılışta şifreli veriden hesaplanır. */
  serialFingerprint?: string;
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
  /** Eski kayıtlarda yok. */
  createdAt?: string;
  suspended?: boolean;
  deletedAt?: string;
  identity?: Identity;
  pushTokens?: string[];
  /** Sürücünün araç tipi ve bagaj kapasitesi; yoksa kısıt uygulanmaz. */
  vehicle?: Vehicle;
  /** Profil fotoğrafının dosya kimliği (meta verisi silinmiş JPEG/PNG). */
  avatarId?: string;
  /**
   * Gönderici hesabının sonradan yaptığı sürücü başvurusu. Onaylanana kadar mevcut onaylı kimlik
   * geçerli kalır; onayda `identity` yerine geçer ve sürücü rolü eklenir.
   */
  driverApplication?: Identity;
  reset?: { hash: string; expiresAt: number; attempts: number };
  code?: { hash: string; expiresAt: number; attempts: number };
}

export interface Offer {
  id: string;
  tripId: string;
  shipmentId: string;
  match: Match;
  /** Teklifi gönderen taraf; kabul veya ret karşı taraftadır. Boş (eski kayıt): gönderici. */
  initiator?: 'driver' | 'sender';
  status: 'pending' | 'accepted' | 'rejected' | 'refused_on_sight' | 'delivered' | 'cancelled';
  /**
   * Gönderici teklifini sürücünün kabul ettiği an. Teklif `pending` kalır; gönderici ödeyip
   * onaylayınca (ücret bloke edilince) kesinleşir.
   */
  driverAcceptedAt?: string;
  delivery?: { code: string; attempts: number; deliveredAt?: string };
  /** Sürücünün paketi fotoğrafla teslim aldığı an. Doluysa iptali yalnızca yönetici yapar. */
  pickedUpAt?: string;
  proofs?: { pickup?: Proof; delivery?: Proof };
  /** Göndericinin bakiyesinden bloke edilen taşıma ücreti. Ücretsiz veya eski kabullerde yok. */
  escrow?: Escrow;
  /** Sürücünün kabulden sonra, alıma 24 saatten az kala vazgeçtiği an (güven puanını etkiler). */
  lateCancelAt?: string;
  /** Sürücünün açık izniyle süren konum paylaşımı. Yalnızca son konum tutulur. */
  tracking?: { startedAt: string; position?: { lat: number; lon: number; at: string } };
  /** Alıcıyla paylaşılan takip bağlantısı; anahtarın yalnızca özeti saklanır. */
  shareLink?: { tokenHash: string; createdAt: string; expiresAt: string };
  createdAt: string;
}

export interface Proof {
  photoId: string;
  at: string;
}

export interface Escrow {
  /** Kuruş */
  amount: number;
  /** held: bloke · paid: sürücüye geçti · refunded: göndericiye iade edildi */
  status: 'held' | 'paid' | 'refunded';
  heldAt: string;
  closedAt?: string;
  /** Bloke tutarı yönetici çözdüyse. */
  closedBy?: string;
  note?: string;
}

export interface Rating {
  id: string;
  offerId: string;
  byId: string;
  forId: string;
  /** Puanlanan tarafın o teslimattaki rolü. */
  forRole: 'driver' | 'sender';
  /** 1–5 */
  score: number;
  comment?: string;
  createdAt: string;
  /** Yönetici yorumu gizlediyse (puan sayılmaya devam eder). */
  hidden?: { byId: string; at: string; note: string };
}

/** Uygulama içi bildirim. */
export interface Notification {
  id: string;
  userId: string;
  title: string;
  text: string;
  at: string;
  /** Aynı olay için okunmamış ikinci bildirim yazılmasın diye. */
  ref?: string;
  readAt?: string;
}

/** Güzergâh alarmı: bu güzergâha uygun yeni ilan açılınca uygulama içi bildirim. */
export interface Alarm {
  id: string;
  userId: string;
  /** trips: yeni yolculuk bekleyen gönderici · shipments: yeni gönderi bekleyen sürücü */
  kind: 'trips' | 'shipments';
  from: Point;
  to: Point;
  /** Yalnızca gönderi alarmında: sürücünün kabul ettiği sapma. */
  maxDetourKm: number;
  /** Aynı ilan için ikinci kez bildirilmez. */
  notified: string[];
  createdAt: string;
}

/**
 * Değişmez bakiye defteri satırı. Tutarlar kuruş cinsinden tam sayıdır; bakiye
 * yalnızca bu satırların toplamıdır. Satır asla güncellenmez veya silinmez;
 * düzeltme yeni bir satırla yapılır.
 */
export interface LedgerEntry {
  id: string;
  userId: string;
  /** Kuruş; artı giriş, eksi çıkış. */
  amount: number;
  /**
   * topup: ödeme sağlayıcısından yükleme (ref = ödeme kimliği)
   * withdrawal_hold: çekim talebi tutarı bakiyeden ayrılır (ref = talep kimliği)
   * withdrawal_release: reddedilen / iptal edilen talebin tutarı geri döner (ref = talep kimliği)
   * adjustment: yöneticinin gerekçeli düzeltmesi (ref = kendi kimliği)
   * fee_hold: kabulde taşıma ücreti göndericiden bloke edilir (ref = teklif kimliği)
   * fee_release: bloke tutar göndericiye tam iade edilir (ref = teklif kimliği)
   * fee_payout: teslimde bloke tutar sürücüye geçer (ref = teklif kimliği)
   */
  kind: 'topup' | 'withdrawal_hold' | 'withdrawal_release' | 'adjustment' | 'fee_hold' | 'fee_release' | 'fee_payout';
  ref: string;
  /** Kullanıcının hareket geçmişinde görünür. */
  note?: string;
  /** İşlemi yapan yönetici. */
  byId?: string;
  at: string;
}

export interface Payment {
  id: string;
  userId: string;
  /** Kuruş */
  amount: number;
  provider: string;
  status: 'pending' | 'succeeded' | 'failed' | 'expired';
  /** Sağlayıcının ödeme formu anahtarı (iyzico: checkout form token). */
  token?: string;
  createdAt: string;
  completedAt?: string;
}

export interface Withdrawal {
  id: string;
  userId: string;
  /** Kuruş */
  amount: number;
  /** Şifreli IBAN (bkz. identity.ts vault); listede yalnızca son 4 hane görünür. */
  ibanSealed: string;
  ibanLast4: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'paid';
  createdAt: string;
  review?: { byId: string; at: string; note: string };
  /** Banka havalesi açıklaması / dekont numarası. */
  paid?: { byId: string; at: string; reference: string };
}

/** Hesap silme talebi. Silme yalnızca yönetici onayıyla yapılır. */
export interface DeletionRequest {
  id: string;
  userId: string;
  status: 'pending' | 'withdrawn' | 'approved' | 'rejected';
  /** Kullanıcının isteğe bağlı gerekçesi; hesap silinince kaldırılır. */
  reason?: string;
  createdAt: string;
  closedAt?: string;
  /** Yöneticinin kararı. */
  review?: { byId: string; at: string; note: string };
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
  /** note: yönetici işlemlerinde gerekçe. Kimlik numarası gibi hassas veri yazılmaz. */
  audit: { id: string; at: string; userId: string | null; action: string; target: string; note?: string }[];
  ledger: LedgerEntry[];
  payments: Payment[];
  withdrawals: Withdrawal[];
  ratings: Rating[];
  notifications: Notification[];
  alarms: Alarm[];
  deletions: DeletionRequest[];
}

const empty = (): Data => ({
  ledger: [],
  payments: [],
  withdrawals: [],
  ratings: [],
  notifications: [],
  alarms: [],
  deletions: [],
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
