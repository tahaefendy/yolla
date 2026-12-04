'use client';

import type { FormEvent, ReactNode } from 'react';
import { api, place, when, type Point, type Shipment, type Trip, type User } from '../lib/api';
import { PhotoView } from '../lib/photo';
import { Confirm, ErrorText, formValues, useAction } from '../lib/ui';

export interface AdminData {
  users: (User & { verified: boolean; suspended: boolean; deleted: boolean })[];
  listings: { trips: Trip[]; shipments: Shipment[] };
  complaints: {
    id: string;
    text: string;
    createdAt: string;
    byName: string;
    againstId: string;
    againstName: string;
    route: { pickup: Point; dropoff: Point; description: string };
    resolution?: { note: string; at: string };
  }[];
  audit: { at: string; userId: string | null; action: string; target: string }[];
}

interface Props {
  data: AdminData;
  token: string;
  reload: () => Promise<void>;
}

const ROLE = { driver: 'Sürücü', sender: 'Gönderici', admin: 'Yönetici' };
const TRIP_STATUS = { active: 'Aktif', cancelled: 'Kapatıldı', completed: 'Tamamlandı' };
const SHIPMENT_STATUS = { open: 'Açık', matched: 'Eşleşti', delivered: 'Teslim edildi', cancelled: 'Kapatıldı' };
const ACTION: Record<string, string> = {
  register: 'Kayıt',
  verify: 'Doğrulama',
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
  'admin.user.suspend': 'Hesap askıya alındı',
  'admin.user.restore': 'Askı kaldırıldı',
  'admin.trip.cancel': 'Yolculuk kapatıldı',
  'admin.shipment.cancel': 'Gönderi kapatıldı',
  'admin.complaint.resolve': 'Şikayet sonuçlandırıldı',
  'trip.cancel': 'Yolculuk iptal edildi',
  'shipment.cancel': 'Gönderi iptal edildi',
  'shipment.photo': 'Fotoğraf eklendi',
  'password.reset': 'Parola sıfırlandı',
  'user.unblock': 'Engel kaldırıldı',
  'account.delete': 'Hesap silindi',
  'identity.submit': 'Kimlik başvurusu gönderildi',
  'admin.identity.view': 'Kimlik belgeleri görüntülendi',
  'admin.identity.approve': 'Kimlik onaylandı',
  'admin.identity.reject': 'Kimlik reddedildi',
};

const nameOf = (data: AdminData, id: string | null) => data.users.find((u) => u.id === id)?.name ?? '—';

function AdminConfirm({ label, effect, path, body, token, reload }: Omit<Props, 'data'> & { label: string; effect: string; path: string; body: unknown }) {
  return (
    <Confirm
      label={label}
      effect={effect}
      onConfirm={async () => {
        try {
          await api(`/admin/${path}`, body, token);
        } finally {
          await reload();
        }
      }}
    />
  );
}

function List({ empty, children }: { empty: string; children: ReactNode[] }) {
  return children.length === 0 ? <p className="muted">{empty}</p> : <ul className="list">{children}</ul>;
}

export function Users({ data, token, reload }: Props) {
  return (
    <section>
      <h2>Kullanıcılar ({data.users.length})</h2>
      <List empty="Kullanıcı yok.">
        {data.users.map((u) => (
          <li key={u.id} className="card">
            <p className="status">{u.deleted ? 'Silinmiş' : u.suspended ? 'Askıda' : u.verified ? 'Doğrulanmış' : 'Doğrulanmamış'}</p>
            <h3>{u.name}</h3>
            <p className="muted">
              {u.email} · {u.roles.map((r) => ROLE[r]).join(', ')}
            </p>
            {!u.roles.includes('admin') && !u.deleted && (
              <AdminConfirm
                label={u.suspended ? 'Askıyı kaldır' : 'Askıya al'}
                effect={
                  u.suspended
                    ? 'Kullanıcı yeniden giriş yapabilecek; kapanan teklifler geri gelmez.'
                    : 'Oturumu kapanır ve açık teklifleri iptal edilir.'
                }
                path={`users/${u.id}/suspension`}
                body={{ suspended: !u.suspended }}
                token={token}
                reload={reload}
              />
            )}
          </li>
        ))}
      </List>
    </section>
  );
}

export function Listings({ data, token, reload }: Props) {
  const { trips, shipments } = data.listings;
  return (
    <>
      <section>
        <h2>Yolculuklar ({trips.length})</h2>
        <List empty="Yolculuk yok.">
          {trips.map((t) => (
            <li key={t.id} className="card">
              <p className="status">{TRIP_STATUS[t.status]}</p>
              <h3>{[t.origin, ...t.stops, t.destination].map(place).join(' → ')}</h3>
              <p className="muted">
                {nameOf(data, t.driverId)} · {when(t.departAt)} · {t.capacityKg} kg · {t.capacityLiters} L
              </p>
              {t.status === 'active' && (
                <AdminConfirm
                  label="Yolculuğu kapat"
                  effect="Bağlı teklifler iptal edilir. Geri alınamaz."
                  path={`trips/${t.id}/cancel`}
                  body={{}}
                  token={token}
                  reload={reload}
                />
              )}
            </li>
          ))}
        </List>
      </section>
      <section>
        <h2>Gönderiler ({shipments.length})</h2>
        <List empty="Gönderi yok.">
          {shipments.map((s) => (
            <li key={s.id} className="card">
              <p className="status">{SHIPMENT_STATUS[s.status]}</p>
              <h3>
                {place(s.pickup)} → {place(s.dropoff)}
              </h3>
              <p>{s.description}</p>
              {s.photoId && <PhotoView shipmentId={s.id} token={token} />}
              <p className="muted">
                {nameOf(data, s.senderId)} · {s.weightKg} kg · {s.volumeLiters} L · son teslim {when(s.deliverBy)}
              </p>
              {(s.status === 'open' || s.status === 'matched') && (
                <AdminConfirm
                  label="Gönderiyi kapat"
                  effect="Bağlı teklifler iptal edilir. Geri alınamaz."
                  path={`shipments/${s.id}/cancel`}
                  body={{}}
                  token={token}
                  reload={reload}
                />
              )}
            </li>
          ))}
        </List>
      </section>
    </>
  );
}

export function Complaints({ data, token, reload }: Props) {
  const sorted = [...data.complaints].sort(
    (a, b) => Number(Boolean(a.resolution)) - Number(Boolean(b.resolution)) || b.createdAt.localeCompare(a.createdAt),
  );
  return (
    <section>
      <h2>Şikayetler ({data.complaints.length})</h2>
      <List empty="Şikayet yok.">
        {sorted.map((c) => (
          <Complaint key={c.id} complaint={c} token={token} reload={reload} />
        ))}
      </List>
    </section>
  );
}

function Complaint({ complaint: c, token, reload }: Omit<Props, 'data'> & { complaint: AdminData['complaints'][number] }) {
  const { busy, error, run } = useAction();
  function resolve(e: FormEvent<HTMLFormElement>) {
    const note = formValues(e).get('note');
    run(async () => {
      await api(`/admin/complaints/${c.id}/resolve`, { note }, token);
      await reload();
    });
  }
  return (
    <li className="card">
      <p className="status">{c.resolution ? 'Sonuçlandı' : 'Açık'}</p>
      <h3>
        {c.byName} → {c.againstName}
      </h3>
      <p className="muted">
        {when(c.createdAt)} · {place(c.route.pickup)} → {place(c.route.dropoff)} · {c.route.description}
      </p>
      <p className="quote">{c.text}</p>
      {c.resolution ? (
        <p>
          Karar ({when(c.resolution.at)}): {c.resolution.note}
        </p>
      ) : (
        <form onSubmit={resolve}>
          <label>
            Karar notu
            <textarea name="note" required maxLength={1000} rows={2} />
          </label>
          <button disabled={busy}>Sonuçlandır</button>
          <p className="muted">Hesabı askıya almak için Kullanıcılar bölümünü kullanın.</p>
          <ErrorText message={error} />
        </form>
      )}
    </li>
  );
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Audit({ data }: Props) {
  return (
    <section>
      <h2>İşlem günlüğü</h2>
      <p className="muted">En yeni üstte; en fazla 500 kayıt.</p>
      <Table
        head={['Zaman', 'Kullanıcı', 'İşlem', 'Hedef']}
        rows={[...data.audit]
          .reverse()
          .map((a) => [when(a.at), nameOf(data, a.userId), ACTION[a.action] ?? a.action, a.target.slice(0, 8)])}
      />
    </section>
  );
}
