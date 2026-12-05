'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/** Her sahnenin süresi (ms). Film son sahneden sonra başa döner. */
const SCENE_MS = 4200;

const SCENES = [
  'Gönderici telefondan paketin nereden nereye gideceğini seçer.',
  'O yöne giden sürücülerden teklifler gelir.',
  'Beğendiği teklifi seçer, ücreti deneme bakiyesinden öder.',
  'Sürücüyle buluşur, paketi teslim eder.',
  'Sürücü zaten gideceği yola çıkar.',
  'Varınca paketi alıcıya teslim kodu ile verir.',
  'Alıcı ve gönderici telefonda konuşur: paket ulaştı.',
  'Gönderici sürücüyü puanlar. Hepsi bu kadar.',
];

const delay = (s: number): CSSProperties => ({ animationDelay: `${s}s` });

/** Basit insan figürü. */
function Person({ x, y, shirt, hair = '#2b2b2b', flip, children }: { x: number; y: number; shirt: string; hair?: string; flip?: boolean; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
      <rect x="-13" y="-6" width="11" height="40" rx="5" fill="#33413a" />
      <rect x="2" y="-6" width="11" height="40" rx="5" fill="#33413a" />
      <rect x="-20" y="-62" width="40" height="62" rx="16" fill={shirt} />
      <circle cx="0" cy="-80" r="17" fill="#f2c6a0" />
      <path d="M-17 -82a17 17 0 0 1 34 0c-6-7-22-9-34 0Z" fill={hair} />
      {children}
    </g>
  );
}

/** Elde tutulan telefon; içerik ekranın içine çizilir. */
function Phone({ x, y, w = 150, h = 260, children }: { x: number; y: number; w?: number; h?: number; children: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height={h} rx="22" fill="#0f1712" />
      <rect x="7" y="7" width={w - 14} height={h - 14} rx="16" fill="#ffffff" />
      <rect x={w / 2 - 18} y="13" width="36" height="5" rx="2.5" fill="#dbe4de" />
      <g transform="translate(16 30)">{children}</g>
    </g>
  );
}

function Box({ x, y, s = 1, className, style }: { x: number; y: number; s?: number; className?: string; style?: CSSProperties }) {
  return (
    <g className={className} style={style}>
      <g transform={`translate(${x} ${y}) scale(${s})`}>
        <rect x="-18" y="-16" width="36" height="32" rx="4" fill="#d79a52" />
        <path d="M-18 -6h36M0 -16v10" stroke="#a86f30" strokeWidth="2.5" />
      </g>
    </g>
  );
}

function Car({ x, y, className, style }: { x: number; y: number; className?: string; style?: CSSProperties }) {
  return (
    <g className={className} style={style}>
      <g transform={`translate(${x} ${y})`}>
        <path d="M-58 0v-22l14-22h62l20 22h18a6 6 0 0 1 6 6V0Z" fill="#08753f" />
        <path d="M-40 -24l9-15h22v15ZM-3 -24v-15h18l13 15Z" fill="#cfe9da" />
        <circle cx="-34" cy="2" r="11" fill="#0f1712" />
        <circle cx="34" cy="2" r="11" fill="#0f1712" />
        <circle cx="-34" cy="2" r="4" fill="#dbe4de" />
        <circle cx="34" cy="2" r="4" fill="#dbe4de" />
      </g>
    </g>
  );
}

function Field({ y, label, value, d }: { y: number; label: string; value: string; d: number }) {
  return (
    <g className="f-in" style={delay(d)}>
      <text x="0" y={y} className="f-small">
        {label}
      </text>
      <rect x="0" y={y + 6} width="118" height="28" rx="8" fill="#eef7f1" stroke="#cfe0d6" />
      <text x="10" y={y + 25} className="f-text">
        {value}
      </text>
    </g>
  );
}

function Scene({ i }: { i: number }) {
  switch (i) {
    case 0:
      return (
        <>
          <Person x={150} y={276} shirt="#08753f">
            <rect x="12" y="-48" width="20" height="30" rx="4" fill="#0f1712" />
          </Person>
          <Phone x={330} y={40}>
            <text x="0" y="14" className="f-title">
              Gönderi yolla
            </text>
            <Field y={40} label="Nereden" value="İstanbul" d={0.3} />
            <Field y={94} label="Nereye" value="Ankara" d={1.1} />
            <g className="f-in" style={delay(1.9)}>
              <path d="M18 182c30-30 60 10 90-26" className="f-draw" fill="none" stroke="#08753f" strokeWidth="3" strokeDasharray="4 6" />
              <circle cx="18" cy="182" r="6" fill="#08753f" />
              <circle cx="108" cy="156" r="6" fill="#0f1712" />
            </g>
          </Phone>
        </>
      );
    case 1:
      return (
        <>
          <Person x={150} y={276} shirt="#08753f">
            <rect x="12" y="-48" width="20" height="30" rx="4" fill="#0f1712" />
          </Person>
          <Phone x={330} y={40}>
            <text x="0" y="14" className="f-title">
              Teklifler
            </text>
            {[
              ['Ahmet', '09:30', '★4,9'],
              ['Elif', '11:00', '★4,8'],
              ['Can', '14:15', '★4,7'],
            ].map(([name, time, star], n) => (
              <g key={name} className="f-slide" style={delay(0.3 + n * 0.5)}>
                <rect x="0" y={28 + n * 56} width="118" height="48" rx="10" fill="#ffffff" stroke="#cfe0d6" className={n === 1 ? 'f-pick' : undefined} />
                <circle cx="20" cy={52 + n * 56} r="12" fill={['#e8890c', '#3b6fd8', '#8a5cc7'][n]} />
                <text x="38" y={48 + n * 56} className="f-text b">
                  {name}
                </text>
                <text x="38" y={64 + n * 56} className="f-small">
                  {time} · {star}
                </text>
              </g>
            ))}
          </Phone>
        </>
      );
    case 2:
      return (
        <>
          <Person x={150} y={276} shirt="#08753f">
            <rect x="12" y="-48" width="20" height="30" rx="4" fill="#0f1712" />
          </Person>
          <Phone x={330} y={40}>
            <text x="0" y="14" className="f-title">
              Ödeme
            </text>
            <text x="0" y="44" className="f-small">
              Elif · İstanbul → Ankara
            </text>
            <text x="0" y="78" className="f-big">
              ₺240
            </text>
            <g className="f-press" style={delay(0.9)}>
              <rect x="0" y="96" width="118" height="34" rx="17" fill="#08753f" />
              <text x="59" y="118" textAnchor="middle" className="f-text w">
                Öde
              </text>
            </g>
            <g className="f-pop" style={delay(1.6)}>
              <circle cx="59" cy="168" r="22" fill="#08753f" />
              <path d="m49 168 7 7 13-14" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              <text x="59" y="208" textAnchor="middle" className="f-text b">
                Ödendi
              </text>
            </g>
          </Phone>
        </>
      );
    case 3:
      return (
        <>
          <Car x={470} y={270} />
          <Person x={200} y={276} shirt="#08753f" />
          <Person x={360} y={276} shirt="#e8890c" hair="#5a3b22" flip />
          <Box x={232} y={226} className="f-hand" />
          <g className="f-in" style={delay(1.8)}>
            <rect x="222" y="74" width="168" height="36" rx="18" fill="#ffffff" stroke="#cfe0d6" />
            <text x="306" y="97" textAnchor="middle" className="f-text">
              Paket teslim alındı
            </text>
          </g>
        </>
      );
    case 4:
      return (
        <>
          <g className="f-skyline">
            <path d="M40 210v-50h20v-20h18v70M90 210v-36h24v36" fill="#cfe0d6" />
            <path d="M520 210v-44h22v-24h16v68M572 210v-30h28v30" fill="#cfe0d6" />
          </g>
          <text x="64" y="236" textAnchor="middle" className="f-text b">
            İstanbul
          </text>
          <text x="566" y="236" textAnchor="middle" className="f-text b">
            Ankara
          </text>
          <rect x="0" y="252" width="640" height="46" fill="#33413a" />
          <path d="M0 275h640" stroke="#fff" strokeWidth="3" strokeDasharray="22 18" className="f-lane" />
          <Car x={0} y={270} className="f-drive" />
        </>
      );
    case 5:
      return (
        <>
          <Car x={110} y={270} />
          <Person x={260} y={276} shirt="#e8890c" hair="#5a3b22" />
          <Person x={420} y={276} shirt="#3b6fd8" hair="#7a4a2a" flip />
          <Box x={292} y={226} className="f-hand" />
          <g className="f-in" style={delay(1.6)}>
            <rect x="398" y="70" width="150" height="54" rx="14" fill="#ffffff" stroke="#cfe0d6" />
            <text x="414" y="92" className="f-small">
              Teslim kodu
            </text>
            <text x="414" y="114" className="f-text b">
              4 8 2 1 9 6
            </text>
          </g>
        </>
      );
    case 6:
      return (
        <>
          <Person x={160} y={276} shirt="#08753f">
            <rect x="8" y="-100" width="14" height="26" rx="4" fill="#0f1712" />
          </Person>
          <Person x={480} y={276} shirt="#3b6fd8" hair="#7a4a2a" flip>
            <rect x="8" y="-100" width="14" height="26" rx="4" fill="#0f1712" />
          </Person>
          <g className="f-waves" fill="none" stroke="#08753f" strokeWidth="3" strokeLinecap="round">
            <path d="M196 150q8 12 0 24" />
            <path d="M208 142q14 20 0 40" />
            <path d="M444 150q-8 12 0 24" />
            <path d="M432 142q-14 20 0 40" />
          </g>
          <g className="f-in" style={delay(0.5)}>
            <rect x="218" y="62" width="120" height="36" rx="18" fill="#3b6fd8" />
            <text x="278" y="85" textAnchor="middle" className="f-text w">
              Paket geldi!
            </text>
          </g>
          <g className="f-in" style={delay(1.4)}>
            <rect x="300" y="108" width="126" height="36" rx="18" fill="#08753f" />
            <text x="363" y="131" textAnchor="middle" className="f-text w">
              Çok sevindim
            </text>
          </g>
        </>
      );
    default:
      return (
        <>
          <Person x={150} y={276} shirt="#08753f">
            <rect x="12" y="-48" width="20" height="30" rx="4" fill="#0f1712" />
          </Person>
          <Phone x={330} y={40}>
            <text x="0" y="14" className="f-title">
              Puan ver
            </text>
            <circle cx="59" cy="62" r="24" fill="#e8890c" />
            <text x="59" y="108" textAnchor="middle" className="f-text b">
              Elif
            </text>
            {[0, 1, 2, 3, 4].map((n) => (
              <g key={n} transform={`translate(${6 + n * 22} 124) scale(0.85)`}>
                <path className="f-star" style={delay(0.4 + n * 0.3)} d="M12 2l3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21l1.4-7L2 9.3l7-.8Z" />
              </g>
            ))}
            <g className="f-in" style={delay(2.2)}>
              <rect x="0" y="162" width="118" height="34" rx="17" fill="#eef7f1" />
              <text x="59" y="184" textAnchor="middle" className="f-text b">
                Teşekkürler!
              </text>
            </g>
          </Phone>
        </>
      );
  }
}

/**
 * Yolla'nın nasıl çalıştığını anlatan kısa animasyon. Kendiliğinden başlar, sonsuz döner;
 * ekrandan çıkınca durur, geri gelince kaldığı yerden sürer. Hareket azaltma tercihinde durmuş başlar.
 */
export default function IntroFilm() {
  const root = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [visible, setVisible] = useState(true);
  const running = playing && visible;

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(Boolean(e && e.intersectionRatio >= 0.35)), { threshold: [0, 0.35, 1] });
    io.observe(el);
    const tab = () => setVisible((v) => (document.hidden ? false : v));
    document.addEventListener('visibilitychange', tab);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', tab);
    };
  }, []);

  // Geçen süre ref'te tutulur; ekran yalnızca çerçeve başına bir kez güncellenir.
  const clock = useRef({ scene: 0, t: 0 });
  useEffect(() => {
    if (!running) return;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const c = clock.current;
      c.t += now - last;
      last = now;
      if (c.t >= SCENE_MS) {
        c.t = 0;
        c.scene = (c.scene + 1) % SCENES.length;
        setScene(c.scene);
      }
      setElapsed(c.t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);

  const jump = (i: number) => {
    clock.current = { scene: i, t: 0 };
    setScene(i);
    setElapsed(0);
  };

  return (
    <figure ref={root} className={running ? 'film' : 'film paused'} aria-label="Yolla nasıl çalışır: kısa animasyon">
      <div className="film-screen">
        <svg viewBox="0 0 640 320" role="img" aria-label={SCENES[scene]}>
          <rect width="640" height="320" fill="#eef7f1" />
          <circle cx="560" cy="40" r="90" fill="#ffffff" opacity="0.6" />
          <circle cx="60" cy="300" r="120" fill="#fff6da" opacity="0.7" />
          <rect x="0" y="296" width="640" height="24" fill="#dbe4de" />
          <g key={scene} className="f-scene">
            <Scene i={scene} />
          </g>
        </svg>
        <button
          type="button"
          className="film-toggle"
          aria-label={playing ? 'Animasyonu duraklat' : 'Animasyonu oynat'}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? (
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 4h4v16H7zM13 4h4v16h-4z" fill="currentColor" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 4l13 8-13 8Z" fill="currentColor" />
            </svg>
          )}
        </button>
      </div>
      <figcaption>
        <div className="film-track">
          {SCENES.map((text, i) => (
            <button key={text} type="button" aria-label={`${i + 1}. sahne: ${text}`} aria-current={i === scene ? 'step' : undefined} onClick={() => jump(i)}>
              <b style={{ width: i < scene ? '100%' : i === scene ? `${(elapsed / SCENE_MS) * 100}%` : '0%' }} />
            </button>
          ))}
        </div>
        <p aria-live="polite">
          <span className="film-step">{scene + 1}/{SCENES.length}</span> {SCENES[scene]}
        </p>
      </figcaption>
    </figure>
  );
}
