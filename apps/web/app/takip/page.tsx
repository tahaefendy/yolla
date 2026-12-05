'use client';

/**
 * Alıcının takip sayfası: oturum gerektirmez. Anahtar adresin # sonrasındadır; sunucu adres
 * günlüklerine düşmez ve API'ye istek gövdesinde gönderilir. Kişisel veri gösterilmez.
 */
import { useEffect, useState } from 'react';
import { api, ApiError, when, type Position } from '../lib/api';
import { PathMap } from '../lib/pathmap';
import { Logo } from '../Header';

const REFRESH_MS = 20_000;

interface Tracking {
  stage: 'waiting' | 'carrying' | 'delivered';
  sharing: boolean;
  position?: Position;
  expiresAt: string;
}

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
      <main id="icerik" className="narrow">
        <h1>Gönderi takibi</h1>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {!data ? (
          !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
        ) : (
          <div className="card" aria-live="polite">
            <p className="status">{STAGE[data.stage]}</p>
            {data.stage === 'carrying' &&
              (data.position ? (
                <>
                  <p>Sürücünün yaklaşık konumu · {when(data.position.at)}</p>
                  <PathMap live={data.position} />
                </>
              ) : (
                <p>{data.sharing ? 'Güncel konum bekleniyor.' : 'Sürücü şu an konum paylaşmıyor.'}</p>
              ))}
            <p className="muted">Sayfa kendiliğinden yenilenir. Bağlantı en geç {when(data.expiresAt)} tarihinde kapanır.</p>
            <p className="muted">Teslim kodunu yalnızca paketi elden aldığınızda sürücüye söyleyin.</p>
          </div>
        )}
      </main>
    </>
  );
}
