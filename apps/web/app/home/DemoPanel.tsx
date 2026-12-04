'use client';

import type { Road } from '../lib/road';
import { PHASES, type Demo } from './demo';

/** Örnek akışın ekranı: alanlar sırayla yazılır, ardından düğmeye basılır. */
export default function DemoPanel({ demo, road }: { demo: Demo; road?: Road }) {
  const phase = PHASES[demo.phase]!;
  const rows = phase.rows(demo.scenario, road);
  // Süre dolmadan yazı biter; duraklatılmış ve henüz başlamamış aşama tam gösterilir.
  const typed = !demo.playing && demo.progress === 0 ? 1 : Math.min(1, demo.progress / 0.6);
  const total = rows.reduce((n, r) => n + r.value.length, 0);
  let budget = Math.ceil(total * typed);
  const done = typed === 1;

  return (
    <section className="demo" aria-label="Örnek gönderi animasyonu">
      <div className="demo-head">
        <span className="demo-badge">Örnek animasyon · gerçek sipariş değil</span>
        <span className="demo-controls">
          <button type="button" className="secondary" onClick={demo.toggle}>
            {demo.playing ? 'Duraklat' : 'Oynat'}
          </button>
          <button type="button" className="secondary" onClick={demo.next}>
            İleri
          </button>
        </span>
      </div>
      <div className="demo-track" aria-hidden="true">
        {PHASES.map((p, i) => (
          <i key={p.title}>
            <b style={{ width: `${i < demo.phase ? 100 : i === demo.phase ? demo.progress * 100 : 0}%` }} />
          </i>
        ))}
      </div>
      <div className="demo-body" key={demo.phase}>
        <div className="demo-title">
          <h3>
            {demo.phase + 1}/{PHASES.length} · {phase.title}
          </h3>
          {phase.status && done && <span className="status">{phase.status}</span>}
        </div>
        <dl>
          {rows.map((r) => {
            const text = r.value.slice(0, Math.max(0, budget));
            budget -= r.value.length;
            return (
              <div key={r.label}>
                <dt>{r.label}</dt>
                <dd>{text || ' '}</dd>
              </div>
            );
          })}
        </dl>
        {phase.button && <span className={demo.progress > 0.75 ? 'demo-button pressed' : 'demo-button'}>{phase.button}</span>}
        {phase.note && <p className="muted">{phase.note}</p>}
      </div>
      <p className="muted">Kendi gönderiniz için soldan veya haritadan bir şehir seçin; animasyon durur.</p>
    </section>
  );
}
