'use client';

import { useEffect, useRef, useState } from 'react';
import { ErrorText } from '../lib/ui';
import PoseGuide from './PoseGuide';

export const POSES = [
  { key: 'center', label: 'Karşıya bakın' },
  { key: 'up', label: 'Yukarı bakın' },
  { key: 'down', label: 'Aşağı bakın' },
  { key: 'right', label: 'Sağa bakın' },
  { key: 'left', label: 'Sola bakın' },
] as const;
export type Selfie = Partial<Record<(typeof POSES)[number]['key'], string>>;

const SECONDS = 3;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Yönlendirmeli çekim: her yön için geri sayar ve kareyi kendisi alır.
 * Başın gerçekten döndüğünü sistem denetlemez; bunu yönetici inceler.
 */
export default function SelfieCapture({ value, onChange }: { value: Selfie; onChange: (s: Selfie) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const run = useRef(0);
  const [phase, setPhase] = useState<'idle' | 'starting' | 'ready' | 'capturing'>('idle');
  const [pose, setPose] = useState(0);
  const [count, setCount] = useState(SECONDS);
  const [error, setError] = useState('');
  const done = POSES.every((p) => value[p.key]);

  function stop() {
    run.current++;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }
  useEffect(() => stop, []);

  async function open() {
    setError('');
    setPhase('starting');
    onChange({});
    const attempt = ++run.current;
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 } }, audio: false });
      if (attempt !== run.current) return media.getTracks().forEach((t) => t.stop());
      stream.current = media;
      video.current!.srcObject = media;
      await video.current!.play();
      setPhase('ready');
    } catch {
      stop();
      setPhase('idle');
      setError('Kamera açılamadı. Tarayıcıda kamera iznini verin ve başka uygulamanın kamerayı kullanmadığından emin olun.');
    }
  }

  function snap() {
    const v = video.current!;
    if (!v.videoWidth) throw new Error('Kamera görüntüsü yok');
    const scale = Math.min(1, 640 / v.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    canvas.getContext('2d')!.drawImage(v, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!;
  }

  async function capture() {
    const attempt = run.current;
    setPhase('capturing');
    const shots: Selfie = {};
    try {
      for (const [i, p] of POSES.entries()) {
        setPose(i);
        for (let s = SECONDS; s > 0; s--) {
          setCount(s);
          await wait(1000);
          if (attempt !== run.current) return;
        }
        shots[p.key] = snap();
      }
      onChange(shots);
    } catch {
      setError('Çekim tamamlanamadı, yeniden deneyin.');
    }
    stop();
    setPhase('idle');
  }

  const live = phase !== 'idle';
  return (
    <fieldset className="selfie">
      <legend>Selfie doğrulaması</legend>
      <p className="muted">
        Ekrandaki gri yüz, başınızı ne yöne çevireceğinizi gösterir. Yüzünüz görünür ve aydınlık olsun. Sırayla karşıya, yukarı, aşağı, sağa ve sola bakacaksınız; her birinde 3 saniye
        sonra fotoğraf kendiliğinden çekilir. Görüntüler yöneticiye gönderilir.
      </p>
      <div className="camera" hidden={!live}>
        <div className="stage">
          <video ref={video} muted playsInline aria-label="Kamera önizlemesi" />
          {phase !== 'starting' && <PoseGuide pose={phase === 'capturing' ? POSES[pose]!.key : 'center'} />}
        </div>
        <div className="prompt" aria-live="assertive">
          {phase === 'capturing' ? (
            <>
              <span>
                {pose + 1}/{POSES.length} · {POSES[pose]!.label}
              </span>
              <strong>{count}</strong>
            </>
          ) : (
            <span>{phase === 'starting' ? 'Kamera açılıyor…' : 'Yüzünüzü gri şeklin içine yerleştirin.'}</span>
          )}
        </div>
      </div>
      {done && !live && (
        <ul className="shots">
          {POSES.map((p) => (
            <li key={p.key}>
              <img src={`data:image/jpeg;base64,${value[p.key]}`} alt={p.label} />
              <span>{p.label}</span>
            </li>
          ))}
        </ul>
      )}
      {phase === 'ready' ? (
        <button type="button" onClick={capture}>
          Çekimi başlat
        </button>
      ) : (
        !live && (
          <button type="button" className="secondary" onClick={open}>
            {done ? 'Yeniden çek' : 'Kamerayı aç'}
          </button>
        )
      )}
      {live && (
        <button
          type="button"
          className="link"
          onClick={() => {
            stop();
            setPhase('idle');
          }}
        >
          Vazgeç
        </button>
      )}
      <ErrorText message={error} />
    </fieldset>
  );
}
