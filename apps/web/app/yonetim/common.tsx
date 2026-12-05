'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { api, type Alarm, type Escrow, type Fee, type Point, type Position, type Shipment, type Trip, type Trust, type User } from '../lib/api';
import type { LedgerEntry, Limits, Payment, Provider, WalletSummary, Withdrawal } from '../lib/money';
import { ErrorText, useAction } from '../lib/ui';

export type AdminUser = User & {
  verified: boolean;
  suspended: boolean;
  deleted: boolean;
  phone: string;
  createdAt?: string;
  balance: number;
  held: number;
  /** Bloke taşıma ücreti. */
  escrow: number;
};

export interface Rating {
  id: string;
  offerId: string;
  byId: string;
  forId: string;
  forRole: 'driver' | 'sender';
  score: number;
  comment?: string;
  createdAt: string;
  hidden?: { at: string; note: string; byName?: string };
  byName?: string;
  forName?: string;
}

export interface OfferView {
  id: string;
  tripId: string;
  shipmentId: string;
  status: 'pending' | 'accepted' | 'rejected' | 'refused_on_sight' | 'delivered' | 'cancelled';
  createdAt: string;
  deliveredAt?: string;
  /** Teklifi gönderen taraf. */
  initiator: 'driver' | 'sender';
  /** Sürücü kabul etti, gönderici ödemesi bekleniyor. */
  driverAcceptedAt?: string;
  match: { score: number; detourKm: number; pickupAt: string; onRoute?: boolean };
  driverId: string;
  driverName?: string;
  senderId: string;
  senderName?: string;
  trip: { origin: Point; stops: Point[]; destination: Point; departAt: string; status: Trip['status'] };
  shipment: { pickup: Point; dropoff: Point; description: string; weightKg: number; volumeLiters: number; status: Shipment['status']; fee?: Fee };
  pickedUpAt?: string;
  lateCancelAt?: string;
  tracking?: { startedAt: string; position?: Position };
  shareLink?: { createdAt: string; expiresAt: string };
  /** Kanıt fotoğraflarının yüklenme zamanı. */
  proofs: { pickup?: string; delivery?: string };
  escrow?: Escrow & { heldAt: string; closedAt?: string; closedByName?: string };
}

export interface AuditRow {
  id: string;
  at: string;
  userId: string | null;
  userName?: string;
  action: string;
  target: string;
  note?: string;
}

export type LedgerRow = LedgerEntry & { userName?: string; byName?: string; byId?: string };
export type PaymentRow = Payment & { userName?: string };
export type WithdrawalRow = Withdrawal & { userName?: string; reviewerName?: string; payerName?: string; balance: number };

export interface Complaint {
  id: string;
  byId: string;
  offerId: string;
  text: string;
  createdAt: string;
  byName: string;
  againstId: string;
  againstName: string;
  route: { pickup: Point; dropoff: Point; description: string };
  resolution?: { note: string; at: string };
  offer?: OfferView;
}

export interface Overview {
  users: { total: number; drivers: number; senders: number; admins: number; suspended: number; unverifiedEmail: number; pendingIdentity: number };
  shipments: Record<string, number>;
  trips: Record<string, number>;
  offers: Record<string, number>;
  complaintsOpen: number;
  deletionsPending: number;
  ratings: number;
  carrying: number;
  sharingLocation: number;
  finance: {
    escrow: number;
    available: number;
    held: number;
    withdrawalsPending: number;
    withdrawalsApproved: number;
    paidOut: number;
    topups: number;
    topups7d: number;
    paymentsPending: number;
    issues: number;
  };
  provider: Provider | null;
  realShipments: boolean;
  recent: AuditRow[];
}

export interface Deletion {
  id: string;
  userId: string;
  userName?: string;
  email: string;
  status: 'pending' | 'withdrawn' | 'approved' | 'rejected';
  reason?: string;
  createdAt: string;
  dueAt: string;
  closedAt?: string;
  review?: { at: string; note: string };
  reviewerName?: string;
  blockers: string[];
}

export interface AdminData {
  deletions: Deletion[];
  overview: Overview;
  users: AdminUser[];
  listings: { trips: Trip[]; shipments: Shipment[] };
  offers: OfferView[];
  complaints: Complaint[];
  ratings: Rating[];
  audit: AuditRow[];
  ledger: LedgerRow[];
  payments: PaymentRow[];
  withdrawals: WithdrawalRow[];
  finance: { issues: string[]; limits: Limits; provider: Provider | null };
}

export interface UserDetail {
  user: AdminUser;
  verification: (AdminUser & {
    status: 'pending' | 'approved' | 'rejected';
    submittedAt: string;
    registry: 'match' | 'mismatch' | 'unavailable';
    sharedNationalId: boolean;
    sharedSerialNo: boolean;
  }) | null;
  trips: Trip[];
  shipments: Shipment[];
  offers: OfferView[];
  wallet: WalletSummary;
  ledger: LedgerRow[];
  payments: Payment[];
  withdrawals: Withdrawal[];
  complaints: (Complaint & { resolution?: { note: string; at: string } })[];
  audit: AuditRow[];
  trust: { driver?: Trust; sender?: Trust };
  ratings: Rating[];
  alarms: (Alarm & { userId: string })[];
}

export interface ActionProps {
  token: string;
  /** Oturumdaki yöneticinin kimliği: kendi bakiyesine ve talebine dokunamaz. */
  me: string;
  reload: () => Promise<void>;
  openUser: (id: string) => void;
}

export interface SectionProps extends ActionProps {
  data: AdminData;
}

export const ROLE = { driver: 'Sürücü', sender: 'Gönderici', admin: 'Yönetici' } as const;
export const TRIP_STATUS: Record<Trip['status'], string> = { active: 'Aktif', cancelled: 'Kapatıldı', completed: 'Tamamlandı' };
export const SHIPMENT_STATUS: Record<Shipment['status'], string> = {
  open: 'Açık',
  matched: 'Eşleşti',
  delivered: 'Teslim edildi',
  cancelled: 'İptal',
};
export const OFFER_STATUS: Record<OfferView['status'], string> = {
  pending: 'Yanıt bekliyor',
  accepted: 'Kabul edildi',
  rejected: 'Reddedildi',
  refused_on_sight: 'Sürücü vazgeçti',
  delivered: 'Teslim edildi',
  cancelled: 'İptal edildi',
};
export const VERIFICATION = { none: 'Başvuru yok', pending: 'Onay bekliyor', approved: 'Onaylı', rejected: 'Reddedildi' };

export const ACTION: Record<string, string> = {
  register: 'Kayıt',
  verify: 'E-posta doğrulama',
  'register.identity_taken': 'Kayıt engellendi (kimlik başka hesapta)',
  'trip.create': 'Yolculuk eklendi',
  'shipment.create': 'Gönderi eklendi',
  'offer.create': 'Teklif gönderildi',
  'offer.accepted': 'Teklif kabul edildi',
  'offer.rejected': 'Teklif reddedildi',
  'offer.refused_on_sight': 'Paket görülüp reddedildi',
  'delivery.bad_code': 'Hatalı teslim kodu',
  'delivery.confirmed': 'Teslim onaylandı',
  'complaint.create': 'Şikayet açıldı',
  'user.block': 'Kullanıcı engellendi',
  'user.unblock': 'Engel kaldırıldı',
  'trip.cancel': 'Yolculuk iptal edildi',
  'shipment.cancel': 'Gönderi iptal edildi',
  'shipment.photo': 'Fotoğraf eklendi',
  'password.reset': 'Parola sıfırlandı',
  'account.delete': 'Hesap silindi',
  'account.deletion.request': 'Hesap silme talebi',
  'account.deletion.withdraw': 'Silme talebi geri çekildi',
  'admin.account.deletion.approve': 'Silme talebi onaylandı',
  'admin.account.deletion.reject': 'Silme talebi reddedildi',
  'avatar.update': 'Profil fotoğrafı yüklendi',
  'avatar.remove': 'Profil fotoğrafı kaldırıldı',
  'driver.apply': 'Sürücü başvurusu gönderildi',
  'admin.driver.approve': 'Sürücü başvurusu onaylandı',
  'admin.driver.reject': 'Sürücü başvurusu reddedildi',
  'offer.driver_accept': 'Sürücü kabul etti (ödeme bekliyor)',
  'offer.cancelled': 'Teklif kapatıldı',
  'identity.submit': 'Kimlik başvurusu gönderildi',
  'payment.start': 'Bakiye yükleme başlatıldı',
  'payment.succeeded': 'Bakiye yüklendi',
  'payment.failed': 'Ödeme başarısız',
  'payment.expired': 'Ödemenin süresi doldu',
  'payment.mismatch': 'Ödeme tutarsız (inceleyin)',
  'withdrawal.request': 'Çekim talebi',
  'withdrawal.cancel': 'Çekim talebi iptal',
  'admin.user.suspend': 'Hesap askıya alındı',
  'admin.user.restore': 'Askı kaldırıldı',
  'admin.user.update': 'Hesap bilgileri düzenlendi',
  'admin.trip.cancel': 'Yolculuk kapatıldı (yönetici)',
  'admin.trip.completed': 'Yolculuk tamamlandı işaretlendi (yönetici)',
  'admin.trip.active': 'Yolculuk yeniden açıldı (yönetici)',
  'admin.shipment.cancelled': 'Gönderi kapatıldı (yönetici)',
  'admin.shipment.open': 'Gönderi yeniden açıldı (yönetici)',
  'admin.shipment.delivered': 'Teslim edildi işaretlendi (yönetici)',
  'admin.shipment.cancel': 'Gönderi kapatıldı (yönetici)',
  'admin.offer.cancel': 'Teklif iptal edildi (yönetici)',
  'admin.complaint.resolve': 'Şikayet sonuçlandırıldı',
  'admin.identity.view': 'Kimlik belgeleri görüntülendi',
  'admin.identity.approve': 'Kimlik onaylandı',
  'admin.identity.reject': 'Kimlik reddedildi',
  'admin.balance.adjust': 'Bakiye düzeltildi',
  'admin.withdrawal.approve': 'Çekim onaylandı',
  'admin.withdrawal.reject': 'Çekim reddedildi',
  'admin.withdrawal.paid': 'Çekim ödendi işaretlendi',
  'admin.withdrawal.iban_view': 'Tam IBAN görüntülendi',
  'admin.payment.check': 'Ödeme sonucu sorgulandı',
  'shipment.risk': 'İlan metninde riskli sözcük',
  'delivery.pickup': 'Paket teslim alındı (fotoğraf)',
  'escrow.hold': 'Taşıma ücreti bloke edildi',
  'escrow.refund': 'Taşıma ücreti iade edildi',
  'escrow.payout': 'Taşıma ücreti sürücüye geçti',
  'admin.escrow.refund': 'Bloke ücret iade edildi (yönetici)',
  'admin.escrow.payout': 'Bloke ücret sürücüye aktarıldı (yönetici)',
  'admin.proof.view': 'Kanıt fotoğrafı görüntülendi',
  'rating.create': 'Puan verildi',
  'admin.rating.hide': 'Yorum gizlendi',
  'admin.rating.show': 'Yorum yeniden gösterildi',
  'tracking.start': 'Konum paylaşımı başladı',
  'tracking.stop': 'Konum paylaşımı durdu',
  'tracking.link_create': 'Takip bağlantısı oluşturuldu',
  'tracking.link_revoke': 'Takip bağlantısı iptal edildi',
  'admin.tracking.revoke': 'Konum paylaşımı kapatıldı (yönetici)',
  'trip.stops': 'Ara duraklar değişti',
  'vehicle.update': 'Araç profili güncellendi',
  'alarm.create': 'Güzergâh alarmı kuruldu',
  'alarm.remove': 'Güzergâh alarmı silindi',
};

/** Türkçe büyük/küçük harf duyarsız arama. */
export const norm = (s: string | undefined | null) => (s ?? '').toLocaleLowerCase('tr-TR');
export const hit = (q: string, ...fields: (string | undefined | null)[]) => {
  const needle = norm(q.trim());
  return !needle || fields.some((f) => norm(f).includes(needle));
};

export const shortId = (id: string) => id.slice(0, 8);

export function UserLink({ id, name, openUser }: { id?: string | null; name?: string; openUser: (id: string) => void }) {
  if (!id) return <>—</>;
  return (
    <button type="button" className="link inline-link" onClick={() => openUser(id)}>
      {name ?? shortId(id)}
    </button>
  );
}

export const ROLES_TEXT = (roles: User['roles']) => roles.map((r) => ROLE[r]).join(', ');

export const accountState = (u: AdminUser) =>
  u.deleted ? 'Silinmiş' : u.suspended ? 'Askıda' : u.verified ? 'Etkin' : 'E-posta doğrulanmamış';

/** Gerekçe isteyen yönetici işlemi: önce gerekçe yazılır, sonra onaylanır. */
export function ReasonAction({
  label,
  effect,
  onSubmit,
  placeholder,
  danger,
}: {
  label: string;
  effect: string;
  onSubmit: (note: string) => Promise<void>;
  placeholder?: string;
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get('note') ?? '');
    run(async () => {
      await onSubmit(note);
      setOpen(false);
    });
  }
  if (!open) {
    return (
      <button type="button" className={danger ? 'secondary danger' : 'secondary'} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <form className="reason" onSubmit={submit}>
      <p className="muted">{effect}</p>
      <label>
        Gerekçe (işlem günlüğüne yazılır)
        <textarea name="note" required minLength={3} maxLength={500} rows={2} placeholder={placeholder} autoFocus />
      </label>
      <div className="actions">
        <button disabled={busy}>{label}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => setOpen(false)}>
          Vazgeç
        </button>
      </div>
      <ErrorText message={error} />
    </form>
  );
}

/** Yönetici API çağrısı; ardından veriyi yeniler. */
export const adminPost = async (token: string, path: string, body: unknown, reload: () => Promise<void>) => {
  try {
    await api(`/admin/${path}`, body, token);
  } finally {
    await reload();
  }
};

export function Filters({ children }: { children: ReactNode }) {
  return (
    <div className="filters" role="search">
      {children}
    </div>
  );
}

export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="search">
      {label}
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Ara…" />
    </label>
  );
}

export function Select<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: Record<string, string>;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Table({ head, rows, empty = 'Kayıt yok.' }: { head: ReactNode[]; rows: ReactNode[][]; empty?: string }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  // Dar ekranda her satır, sütun adlarıyla birlikte alt alta bir kutuya dönüşür (bkz. admin.css).
  return (
    <div className="scroll">
      <table className="stack">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j} data-label={typeof head[j] === 'string' ? (head[j] as string) : ''}>
                  <span>{cell}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Uzun listelerde sayfalama: ilk N kayıt, "daha fazla" ile artar. */
export function useLimit(step = 50) {
  const [limit, setLimit] = useState(step);
  const more = (total: number) =>
    total > limit ? (
      <button type="button" className="secondary" onClick={() => setLimit((l) => l + step)}>
        Daha fazla göster ({total - limit} kaldı)
      </button>
    ) : null;
  return { limit, more, reset: () => setLimit(step) };
}
