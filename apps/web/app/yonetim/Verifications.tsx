'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, when, type User } from '../lib/api';
import { Confirm, ErrorText, useAction } from '../lib/ui';

export type Entry = User & {
  /** Gönderici hesabının sonradan yaptığı sürücü başvurusu. */
  kind?: 'driver';
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  registry: 'match' | 'mismatch' | 'unavailable';
  sharedNationalId: boolean;
  sharedSerialNo: boolean;
  deleted: boolean;
};

interface Detail {
  person: {
    nationalId: string;
    serialNo: string;
    firstName: string;
    lastName: string;
    birthDate: string;
    license?: { number: string; class: string; issuedAt: string; expiresAt: string };
  };
  email: string;
  phone: string;
  submittedAt: string;
  photos: { kind: string; data: string }[];
}

const STATUS = { pending: 'İnceleme bekliyor', approved: 'Onaylı', rejected: 'Reddedildi' };
const ORDER = { pending: 0, rejected: 1, approved: 2 };
const REGISTRY = {
  match: 'Nüfus kaydıyla eşleşti',
  mismatch: 'Nüfus kaydıyla EŞLEŞMEDİ: onaylanamaz, reddedin',
  unavailable: 'Nüfus kaydı sorgusu yapılamadı: bilgileri elle doğrulayın',
};
const PHOTO: Record<string, string> = {
  licenseFront: 'Sürücü belgesi, ön',
  licenseBack: 'Sürücü belgesi, arka',
  'selfie-center': 'Selfie: karşı',
  'selfie-up': 'Selfie: yukarı',
  'selfie-down': 'Selfie: aşağı',
  'selfie-right': 'Selfie: sağ',
  'selfie-left': 'Selfie: sol',
};

export default function Verifications({ token }: { token: string }) {
  const [list, setList] = useState<Entry[] | null>(null);
  const { error, run } = useAction();
  const load = useCallback(async () => setList(await api<Entry[]>('/admin/verifications', undefined, token)), [token]);

  useEffect(() => {
    run(load);
    // run her çizimde yenilenir; yalnızca load değişince çalışmalı.
  }, [load]);

  return (
    <section>
      <h2>Kimlik onayı ({list?.filter((e) => e.status === 'pending' && !e.deleted).length ?? 0} bekliyor)</h2>
      <ErrorText message={error} />
      {list?.length === 0 && <p className="empty">Kimlik başvurusu yok.</p>}
      <ul className="list">
        {[...(list ?? [])]
          .sort((a, b) => ORDER[a.status] - ORDER[b.status])
          .map((e) => (
            <Application key={`${e.id}-${e.kind ?? ''}-${e.submittedAt}`} entry={e} token={token} reload={load} />
          ))}
      </ul>
    </section>
  );
}

export function Application({ entry: e, token, reload }: { entry: Entry; token: string; reload: () => Promise<void> }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();

  async function decide(approve: boolean) {
    try {
      await api(`/admin/users/${e.id}/verification`, { approve, note, submittedAt: detail!.submittedAt, kind: e.kind }, token);
    } finally {
      await reload();
    }
  }

  const p = detail?.person;
  return (
    <li className="card">
      <p className="status">{e.deleted ? 'Hesap silinmiş' : STATUS[e.status]}</p>
      <h3>{e.name}</h3>
      <p className="muted">
        {e.email} · {e.kind === 'driver' ? 'Sürücü başvurusu (mevcut gönderici)' : e.roles.includes('driver') ? 'Sürücü' : 'Gönderici'} · {when(e.submittedAt)}
      </p>
      <p className="muted">
        {REGISTRY[e.registry]}
        {e.registry === 'match' && e.roles.includes('driver') && ' · Sürücü belgesi ve selfie elle incelenmeli'}
      </p>
      {e.sharedNationalId && <p className="notice">Aynı kimlik numarası başka bir hesapta da kullanılmış.</p>}
      {e.sharedSerialNo && <p className="notice">Aynı seri numarası başka bir hesapta da kullanılmış.</p>}
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={() => (detail ? setDetail(null) : run(async () => setDetail(await api<Detail>(`/admin/users/${e.id}/identity`, { kind: e.kind }, token))))}
      >
        {detail ? 'Belgeleri kapat' : 'Belgeleri incele'}
      </button>
      {detail && p && (
        <>
          <p className="muted">Bu görüntüleme işlem günlüğüne kaydedildi.</p>
          <dl className="summary">
            <dt>Ad soyad</dt>
            <dd>
              {p.firstName} {p.lastName}
            </dd>
            <dt>T.C. kimlik no</dt>
            <dd>{p.nationalId}</dd>
            <dt>Seri no</dt>
            <dd>{p.serialNo}</dd>
            <dt>Doğum tarihi</dt>
            <dd>{p.birthDate}</dd>
            <dt>Telefon</dt>
            <dd>{detail.phone || 'silinmiş'}</dd>
            {p.license && (
              <>
                <dt>Sürücü belgesi</dt>
                <dd>
                  {p.license.number} · sınıf {p.license.class} · {p.license.issuedAt} / {p.license.expiresAt}
                </dd>
              </>
            )}
          </dl>
          <ul className="documents">
            {detail.photos.map((photo) => (
              <li key={photo.kind}>
                <img src={photo.data} alt={PHOTO[photo.kind]} />
                <span className="muted">{PHOTO[photo.kind]}</span>
              </li>
            ))}
          </ul>
          {!e.deleted && (
            <>
              {e.status !== 'approved' && e.registry !== 'mismatch' && (
                <Confirm label="Onayla" effect="Belgeleri kontrol ettiniz mi?" onConfirm={() => decide(true)} />
              )}
              <label>
                Ret gerekçesi (kullanıcı görür)
                <input value={note} maxLength={500} onChange={(ev) => setNote(ev.target.value)} />
              </label>
              <Confirm label="Reddet" effect={e.kind === 'driver' ? 'Yalnızca sürücü başvurusu kapanır; gönderici hesabı etkilenmez.' : 'Kullanıcının açık teklifleri kapanır.'} onConfirm={() => decide(false)} />
            </>
          )}
        </>
      )}
      <ErrorText message={error} />
    </li>
  );
}
