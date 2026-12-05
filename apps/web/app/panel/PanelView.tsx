'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, readSession, refreshSessionUser, writeSession, type Offer, type Session, type Shipment, type Trip, type User } from '../lib/api';
import Footer from '../Footer';
import Header from '../Header';
import PageHero from '../PageHero';
import { useOnNotice } from '../lib/live';
import { formatTL, type WalletSummary } from '../lib/money';
import { ErrorText } from '../lib/ui';
import VerificationPanel from '../identity/VerificationPanel';
import DriverSection from './DriverSection';
import SenderSection from './SenderSection';

interface Data {
  trips: Trip[];
  shipments: Shipment[];
  offers: Offer[];
  realShipments: boolean;
  escrow: boolean;
  me: User;
  wallet: WalletSummary | null;
}

export type PanelRole = 'sender' | 'driver';

/** Gönderici ve sürücü panelinin ortak kabuğu. Her rota yalnızca kendi rolünün kayıtlarını gösterir. */
export default function PanelView({ role }: { role: PanelRole }) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const s = readSession();
    if (!s) return router.replace('/giris');
    setSession(s);
  }, [router]);

  const reload = useCallback(async () => {
    if (!session) return;
    const { token } = session;
    try {
      // Rol oturum açıldıktan sonra değişmiş olabilir (ör. sürücü başvurusu onaylandı).
      const me = await api<User>('/me', undefined, token);
      refreshSessionUser(me);
      if (!me.roles.includes(role)) {
        return router.replace(role === 'driver' ? '/panel/surucu/basvuru' : '/panel/surucu');
      }
      const [health, trips, shipments, offers, wallet] = await Promise.all([
        api<{ realShipments: boolean; escrow: boolean }>('/health'),
        role === 'driver' ? api<Trip[]>('/trips/mine', undefined, token) : [],
        role === 'sender' ? api<Shipment[]>('/shipments/mine', undefined, token) : [],
        api<Offer[]>('/offers', undefined, token),
        api<WalletSummary>('/wallet', undefined, token).catch(() => null),
      ]);
      setData({ trips, shipments, offers: offers.filter((o) => o.side === role), realShipments: health.realShipments, escrow: health.escrow, me, wallet });
      setError('');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        writeSession(null);
        return router.replace('/giris');
      }
      setError(e instanceof Error ? e.message : 'Beklenmeyen hata.');
    }
  }, [session, router, role]);

  useEffect(() => {
    reload();
  }, [reload]);
  useOnNotice(reload);

  if (!session) return null;
  const sender = role === 'sender';
  const roles = data?.me.roles ?? session.user.roles;
  const other = sender
    ? { href: '/panel/surucu', text: roles.includes('driver') ? 'Sürücü' : 'Sürücü ol' }
    : roles.includes('sender')
      ? { href: '/panel/gonderici', text: 'Gönderici' }
      : null;

  return (
    <>
      <Header>
        <button className="secondary" onClick={reload}>
          Yenile
        </button>
      </Header>
      <PageHero
        eyebrow={['Panel', sender ? 'gönderici' : 'sürücü']}
        title={`Merhaba, ${session.user.name.split(' ')[0]}`}
        description={
          sender
            ? 'Gönderinizi ekleyin, yolu uyan sürücülere teklif gönderin, gelen teklifleri yanıtlayın.'
            : 'Yolculuğunuzu ekleyin, yolunuza uyan gönderileri bulun, gelen teklifleri yanıtlayın.'
        }
        aside={
          <>
            {other && (
              <nav className="tabs role-tabs" aria-label="Panel">
                <Link className="button" href={sender ? '/panel/gonderici' : '/panel/surucu'} aria-current="page">
                  {sender ? 'Gönderici' : 'Sürücü'}
                </Link>
                <Link className="button secondary" href={other.href}>
                  {other.text}
                </Link>
              </nav>
            )}
            {data?.wallet && (
              <Link className="wallet-pill" href="/panel/bakiye">
                <span className="muted">Bakiye</span>
                <strong>{formatTL(data.wallet.available)}</strong>
                {data.wallet.held + data.wallet.escrow > 0 && <span className="muted">{formatTL(data.wallet.held + data.wallet.escrow)} bloke</span>}
                <span className="go" aria-hidden="true">
                  →
                </span>
              </Link>
            )}
          </>
        }
      >
        {data && <Journey me={data.me} role={role} listings={sender ? data.shipments.length : data.trips.length} offers={data.offers.length} />}
      </PageHero>
      <main id="icerik" className="panel-page after-hero">
        {data && !data.realShipments && (
          <p className="notice slim">
            Eşleşme denemesi: gerçek gönderi taşınmaz. Kabulden sonra iletişim bilgisi paylaşılmaz ve teslim adımı açılmaz.
          </p>
        )}

        {data && <VerificationPanel me={data.me} token={session.token} reload={reload} />}

        <ErrorText message={error} />
        {!data ? (
          !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
        ) : sender ? (
          <SenderSection
            locked={data.me.verification !== 'approved'}
            token={session.token}
            shipments={data.shipments}
            offers={data.offers}
            realShipments={data.realShipments}
            escrow={data.escrow}
            balance={data.wallet?.available}
            reload={reload}
          />
        ) : (
          <DriverSection
            me={data.me}
            locked={data.me.verification !== 'approved' || data.me.licenseExpired}
            token={session.token}
            trips={data.trips}
            offers={data.offers}
            realShipments={data.realShipments}
            escrow={data.escrow}
            reload={reload}
          />
        )}
      </main>
      <Footer compact />
    </>
  );
}

/** İlk kez gelen kullanıcıya nerede olduğunu gösteren üç adımlık yol. */
function Journey({ me, role, listings, offers }: { me: User; role: PanelRole; listings: number; offers: number }) {
  const approved = me.verification === 'approved';
  const sender = role === 'sender';
  const items = [
    { title: 'Kimlik onayı', text: approved ? 'Onaylandı' : me.verification === 'pending' ? 'Yönetici inceliyor' : 'Bilgilerinizi gönderin', done: approved },
    { title: sender ? 'Gönderi ekle' : 'Yolculuk ekle', text: listings ? `${listings} kayıt` : 'Adım adım doldurun', done: listings > 0 },
    { title: 'Eşleş', text: offers ? `${offers} teklif` : sender ? 'Sürücü bulun veya teklif bekleyin' : 'Gönderi bulun veya teklif bekleyin', done: offers > 0 },
  ];
  if (items.every((i) => i.done)) return null;
  const current = items.findIndex((i) => !i.done);
  return (
    <ol className="journey" aria-label="İlerleme">
      {items.map((i, n) => (
        <li key={i.title} className={i.done ? 'done' : n === current ? 'on' : ''} aria-current={n === current ? 'step' : undefined}>
          <span className="dot" aria-hidden="true">
            {i.done ? '✓' : n + 1}
          </span>
          <span>
            <strong>{i.title}</strong>
            <small>{i.text}</small>
          </span>
        </li>
      ))}
    </ol>
  );
}
