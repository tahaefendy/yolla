'use client';

/** İlan ve güven bilgisinin ortak gösterimleri: boyut seçici, ücret, risk uyarısı, rozetler. */
import { SIZE_CLASSES, sizeClass, type SizeId } from '../../../../packages/core/src/pricing.ts';
import { riskWarnings } from '../../../../packages/core/src/risk.ts';
import { TRUST_LEVEL } from '../../../../packages/core/src/trust.ts';
import { VEHICLE_TYPES } from '../../../../packages/core/src/vehicles.ts';
import { when, type Fee, type Trust, type VehicleType } from './api';
import { SIZES } from './draft';
import { formatTL } from './money';

const BOX: Record<SizeId, number> = { envelope: 18, small: 24, medium: 32, large: 40, xlarge: 48 };

/** Küçükten büyüğe büyüyen koli çizimi. */
function SizeIcon({ id }: { id: SizeId }) {
  const s = BOX[id];
  return (
    <svg className="size-icon" width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      {id === 'envelope' ? (
        <path d="M8 16h32v20H8zM8 16l16 12 16-12" />
      ) : (
        <g transform={`translate(${(48 - s) / 2} ${48 - s})`}>
          <path d={`M1 ${s * 0.3}h${s - 2}v${s * 0.7 - 1}H1zM1 ${s * 0.3}L${s * 0.2} 1h${s * 0.6}L${s - 1} ${s * 0.3}M${s / 2} 1v${s * 0.55}`} />
        </g>
      )}
    </svg>
  );
}

export function SizePicker({ value, onPick }: { value: SizeId | ''; onPick: (id: SizeId) => void }) {
  return (
    <fieldset className="sizes">
      <legend>Paket boyutu</legend>
      <div className="chips pairs">
        {SIZE_CLASSES.map((c) => (
          <label key={c.id} className="chip">
            <input type="radio" name="sizeClass" checked={value === c.id} onChange={() => onPick(c.id)} />
            <span>
              <SizeIcon id={c.id} />
              {c.label}
              <small>{c.example}</small>
              <small className="chip-note">{c.hint}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const sizeOf = (kg: string | number, liters: string | number): SizeId | '' =>
  Number(kg) > 0 && Number(liters) > 0 ? sizeClass(Number(kg), Number(liters)).id : '';

export const feeText = (fee: Fee) => `${formatTL(fee.amount)} (${fee.distanceKm} km · ${SIZES[fee.size].label})`;

/** Yalnızca uyarı: engellemez, yasaklı yük beyanının yerine geçmez. */
export function RiskWarning({ text, audience = 'sender' }: { text: string; audience?: 'sender' | 'driver' | 'admin' }) {
  const found = riskWarnings(text);
  if (found.length === 0) return null;
  return (
    <div className="notice risk" role="status">
      <strong>Dikkat: yasaklı veya riskli ürün olabilir.</strong>
      <ul>
        {found.map((w) => (
          <li key={w.category}>
            {w.category} <span className="muted">(“{w.words.join('”, “')}”)</span>
          </li>
        ))}
      </ul>
      <p>
        {audience === 'sender'
          ? 'Yasaklı veya tehlikeli madde gönderilemez. İçeriği kontrol edin.'
          : audience === 'driver'
            ? 'Paketi açık halde görmeden kabul etmeyin; şüphede reddedin.'
            : 'İlan metnini inceleyin.'}{' '}
        Bu uyarı sözcüklere bakar; yanılabilir.
      </p>
    </div>
  );
}

export const vehicleLabel = (type?: VehicleType) => (type ? VEHICLE_TYPES[type].label : '');

export function TrustBadges({ trust, driver }: { trust: Trust; driver?: boolean }) {
  return (
    <div className="trust">
      <ul className="badges" aria-label="Güven bilgileri">
        {driver && <li className={`level ${trust.level}`}>{TRUST_LEVEL[trust.level]} sürücü</li>}
        <li>{trust.rating === null ? 'Henüz puan yok' : `★ ${trust.rating.toLocaleString('tr-TR')} (${trust.ratingCount})`}</li>
        <li>{trust.deliveries} teslimat</li>
        {trust.badges.map((b) => (
          <li key={b}>{b}</li>
        ))}
        {trust.lateCancels > 0 && <li className="warn">{trust.lateCancels} son dakika iptali</li>}
      </ul>
      {trust.comments.length > 0 && (
        <details>
          <summary>Son yorumlar</summary>
          {trust.comments.map((c) => (
            <p key={c.at + c.comment} className="quote">
              ★ {c.score} · {c.comment}
              <br />
              <span className="muted">{when(c.at)}</span>
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
