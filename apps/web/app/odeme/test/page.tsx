'use client';

/**
 * SAHTE ödeme sayfası (yalnızca geliştirme). Gerçek iyzico'da bu sayfanın yerini
 * iyzico'nun kendi ödeme sayfası alır; kart bilgisi yalnızca orada girilir.
 * Burada hiçbir kart alanı yoktur ve hiçbir dış adrese istek gitmez.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Footer from '../../Footer';
import Header from '../../Header';
import PageHero from '../../PageHero';
import { api, readSession, type Session } from '../../lib/api';
import { formatTL, safeRedirect } from '../../lib/money';
import { ErrorText, useAction } from '../../lib/ui';

interface TestSession {
  amount: number;
  outcome: 'pending' | 'succeeded' | 'failed';
  callbackUrl: string;
}

export default function TestPayment() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [token, setToken] = useState('');
  const [info, setInfo] = useState<TestSession | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    const s = readSession();
    if (!s) return router.replace('/giris');
    setSession(s);
    const t = new URLSearchParams(window.location.search).get('token') ?? '';
    setToken(/^[\w-]{1,128}$/.test(t) ? t : '');
  }, [router]);

  useEffect(() => {
    if (!session || !token) return;
    run(async () => setInfo(await api<TestSession>(`/payments/test/${token}`, undefined, session.token)));
    // run her çizimde yenilenir.
  }, [session, token]);

  const decide = (approve: boolean) =>
    run(async () => {
      const r = await api<{ callbackUrl: string }>(`/payments/test/${token}`, { approve }, session!.token);
      // Sağlayıcı kullanıcıyı dönüş adresine gönderir; sonuç orada sunucudan sorgulanır.
      window.location.assign(safeRedirect(r.callbackUrl));
    });

  if (!session) return null;
  return (
    <>
      <Header />
      <PageHero
        narrow
        eyebrow={['Test modu', 'gerçek para yok']}
        title="Test ödeme ekranı"
        description="Bu ekran iyzico ödeme sayfasının yerine geçen bir denemedir. Kart bilgisi istenmez, hiçbir ödeme kuruluşuna bağlanılmaz ve hesabınızdan para çekilmez."
      />
      <main id="icerik" className="narrow after-hero">
        <div className="card pay-card">
          <p className="test-badge">TEST MODU · GERÇEK PARA YOK</p>
          {!token && <ErrorText message="Ödeme bağlantısı geçersiz." />}
          {info && (
            <>
              <dl className="summary">
                <dt>Tutar</dt>
                <dd>{formatTL(info.amount)}</dd>
                <dt>Açıklama</dt>
                <dd>Yolla bakiye yükleme</dd>
                <dt>Durum</dt>
                <dd>{info.outcome === 'pending' ? 'Karar bekleniyor' : info.outcome === 'succeeded' ? 'Onaylandı' : 'Reddedildi'}</dd>
              </dl>
              {info.outcome === 'pending' ? (
                <div className="actions">
                  <button disabled={busy} onClick={() => decide(true)}>
                    Ödemeyi onayla (test)
                  </button>
                  <button className="secondary" disabled={busy} onClick={() => decide(false)}>
                    Ödemeyi reddet (test)
                  </button>
                </div>
              ) : (
                <button className="secondary" onClick={() => window.location.assign(safeRedirect(info.callbackUrl))}>
                  Bakiye sayfasına dön
                </button>
              )}
            </>
          )}
          <ErrorText message={error} />
        </div>
      </main>
      <Footer compact />
    </>
  );
}
