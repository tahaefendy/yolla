'use client';

import { when } from '../lib/api';
import { formatTL } from '../lib/money';
import { ACTION, OFFER_STATUS, SHIPMENT_STATUS, TRIP_STATUS, UserLink, type SectionProps } from './common';

export type Tab = 'overview' | 'users' | 'orders' | 'trips' | 'offers' | 'finance' | 'identity' | 'deletions' | 'complaints' | 'ratings' | 'audit';

export default function Overview({ data, openUser, goto }: SectionProps & { goto: (tab: Tab) => void }) {
  const o = data.overview;
  const todo = [
    { n: o.users.pendingIdentity, text: 'kimlik başvurusu onay bekliyor', tab: 'identity' as const },
    { n: o.finance.withdrawalsPending, text: 'çekim talebi karar bekliyor', tab: 'finance' as const },
    { n: o.finance.withdrawalsApproved, text: 'onaylı çekim ödeme bekliyor', tab: 'finance' as const },
    { n: o.complaintsOpen, text: 'şikayet açık', tab: 'complaints' as const },
    { n: o.deletionsPending, text: 'hesap silme talebi bekliyor', tab: 'deletions' as const },
    { n: o.finance.issues, text: 'defter tutarsızlığı var (inceleyin)', tab: 'finance' as const },
    { n: o.finance.paymentsPending, text: 'ödeme sonucu bekleniyor', tab: 'finance' as const },
  ].filter((x) => x.n > 0);

  const breakdown = (counts: Record<string, number>, labels: Record<string, string>) =>
    Object.entries(labels)
      .map(([k, label]) => `${label} ${counts[k] ?? 0}`)
      .join(' · ');

  return (
    <section>
      <h2>Özet</h2>
      {o.provider && !o.provider.live && (
        <p className="notice test-mode">
          <strong>Ödeme: TEST MODU.</strong> Bakiye yüklemeleri sahte sağlayıcıyla yapılıyor; gerçek para yok.
        </p>
      )}
      {!o.provider && <p className="notice">Ödeme sağlayıcısı bağlı değil: bakiye yükleme kapalı.</p>}

      <h3 className="subhead">Yapılacaklar</h3>
      {todo.length === 0 ? (
        <p className="empty">Bekleyen iş yok.</p>
      ) : (
        <ul className="todo">
          {todo.map((t) => (
            <li key={t.text}>
              <button type="button" className="secondary" onClick={() => goto(t.tab)}>
                <strong>{t.n}</strong> {t.text}
              </button>
            </li>
          ))}
        </ul>
      )}

      <dl className="stats">
        <div>
          <dt>Kullanıcı</dt>
          <dd>{o.users.total}</dd>
          <small>
            {o.users.drivers} sürücü · {o.users.senders} gönderici · {o.users.suspended} askıda · {o.users.unverifiedEmail} e-posta
            doğrulanmamış
          </small>
        </div>
        <div>
          <dt>Gönderi (sipariş)</dt>
          <dd>{Object.values(o.shipments).reduce((a, b) => a + b, 0)}</dd>
          <small>{breakdown(o.shipments, SHIPMENT_STATUS)}</small>
        </div>
        <div>
          <dt>Yolculuk</dt>
          <dd>{Object.values(o.trips).reduce((a, b) => a + b, 0)}</dd>
          <small>{breakdown(o.trips, TRIP_STATUS)}</small>
        </div>
        <div>
          <dt>Teklif</dt>
          <dd>{Object.values(o.offers).reduce((a, b) => a + b, 0)}</dd>
          <small>{breakdown(o.offers, { pending: OFFER_STATUS.pending, accepted: 'Kabul', delivered: 'Teslim', cancelled: 'İptal' })}</small>
        </div>
        <div>
          <dt>Kullanıcı bakiyeleri (toplam)</dt>
          <dd>{formatTL(o.finance.available)}</dd>
          <small>Çekim için bloke {formatTL(o.finance.held)}</small>
        </div>
        <div>
          <dt>Bloke taşıma ücreti</dt>
          <dd>{formatTL(o.finance.escrow)}</dd>
          <small>
            {o.carrying} paket taşınıyor · {o.sharingLocation} konum paylaşımı açık
          </small>
        </div>
        <div>
          <dt>Puan</dt>
          <dd>{o.ratings}</dd>
          <small>
            <button type="button" className="link" onClick={() => goto('ratings')}>
              Yorumları incele
            </button>
          </small>
        </div>
        <div>
          <dt>Yüklemeler</dt>
          <dd>{formatTL(o.finance.topups)}</dd>
          <small>Son 7 gün {formatTL(o.finance.topups7d)} · ödenen çekim {formatTL(o.finance.paidOut)}</small>
        </div>
      </dl>

      <h3 className="subhead">Son işlemler</h3>
      <ul className="feed">
        {o.recent.map((a) => (
          <li key={a.id}>
            <span className="muted">{when(a.at)}</span> <UserLink id={a.userId} name={data.users.find((u) => u.id === a.userId)?.name} openUser={openUser} />{' '}
            {ACTION[a.action] ?? a.action}
            {a.note && <span className="muted"> · {a.note}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
