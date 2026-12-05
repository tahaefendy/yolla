'use client';

/**
 * Alıcının takip sayfası: oturum gerektirmez. Anahtar adresin # sonrasındadır; sunucu adres
 * günlüklerine düşmez ve API'ye istek gövdesinde gönderilir. Kişisel veri gösterilmez.
 */
import { useEffect, useState } from 'react';
import { api, ApiError, when, type Position } from '../lib/api';
import { PathMap } from '../lib/pathmap';
import Footer from '../Footer';
import { Logo } from '../Header';
import PageHero from '../PageHero';

const REFRESH_MS = 20_000;

interface Tracking {
  stage: 'waiting' | 'carrying' | 'delivered';
  sharing: boolean;
  position?: Position;
  expiresAt: string;
}

const STEP = { waiting: 'Teslim alınacak', carrying: 'Yolda', delivered: 'Teslim edildi' };

const STAGE = {
  waiting: 'Sürücü paketi henüz teslim almadı',
  carrying: 'Paket yolda',
  delivered: 'Paket teslim edildi',
};

export default function Track() {
  const [data, setData] = useState<Tracking>();
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let run = 0;
    const load = async (id: number) => {
      const token = window.location.hash.slice(1);
      try {
        if (!token) throw new ApiError(404, 'Takip bağlantısı eksik.');
        const next = await api<Tracking>('/track', { token });
        if (cancelled || id !== run) return;
        setData(next);
        setError('');
      } catch (e) {
        if (cancelled || id !== run) return;
        setError(e instanceof Error ? e.message : 'Beklenmeyen hata.');
        // Geçersiz bağlantı yeniden denenmez; eski konum ekranda kalmaz.
        if (e instanceof ApiError && e.status === 404) return setData(undefined);
      }
      timer = setTimeout(() => load(id), REFRESH_MS);
    };
    const restart = () => {
      clearTimeout(timer);
      setData(undefined);
      setError('');
      load(++run);
    };
    restart();
    window.addEventListener('hashchange', restart);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('hashchange', restart);
    };
  }, []);

  return (
    <>
      <header className="topbar">
        <Logo />
      </header>
      <PageHero
        narrow
        eyebrow={['Takip', 'canlı']}
        title="Gönderi takibi"
        description="Paketinizin nerede olduğunu buradan izleyin. Sayfa kendiliğinden yenilenir."
      />
      <main id="icerik" className="narrow after-hero">
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {!data ? (
          !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
        ) : (
          <div className="card track-card" aria-live="polite">
            <ol className="track-steps" aria-label="Teslimat aşaması">
              {(['waiting', 'carrying', 'delivered'] as const).map((k, i) => {
                const at = ['waiting', 'carrying', 'delivered'].indexOf(data.stage);
                return (
                  <li key={k} className={i < at ? 'done' : i === at ? 'on' : ''} aria-current={i === at ? 'step' : undefined}>
                    <span className="dot" aria-hidden="true">
                      {i < at || data.stage === 'delivered' ? '✓' : i + 1}
                    </span>
                    <span>{STEP[k]}</span>
                  </li>
                );
              })}
            </ol>
            <h2>{STAGE[data.stage]}</h2>
            {data.stage === 'carrying' &&
              (data.position ? (
                <>
                  <p className="muted">Sürücünün yaklaşık konumu · {when(data.position.at)}</p>
                  <PathMap live={data.position} />
                </>
              ) : (
                <p className="muted">{data.sharing ? 'Güncel konum bekleniyor.' : 'Sürücü şu an konum paylaşmıyor.'}</p>
              ))}
            <ul className="track-notes">
              <li>Teslim kodunu yalnızca paketi elden aldığınızda sürücüye söyleyin.</li>
              <li>Bu bağlantı en geç {when(data.expiresAt)} tarihinde kapanır.</li>
            </ul>
          </div>
        )}
      </main>
      <Footer compact />
    </>
  );
}
