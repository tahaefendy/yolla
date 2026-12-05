import { riskWarnings } from '../../../packages/core/src/risk.ts';
import { TRUST_LEVEL } from '../../../packages/core/src/trust.ts';
import type { TrustSummary } from './api';
import { Card, T } from './ui';

export const trustText = (t: TrustSummary, driver: boolean) =>
  [
    driver ? `${TRUST_LEVEL[t.level]} sürücü` : null,
    t.rating === null ? 'henüz puan yok' : `★ ${t.rating} (${t.ratingCount})`,
    `${t.deliveries} teslimat`,
    ...t.badges,
    t.lateCancels > 0 ? `${t.lateCancels} son dakika iptali` : null,
  ]
    .filter(Boolean)
    .join(' · ');

/** Yalnızca uyarı; yasaklı yük beyanının yerine geçmez. */
export function RiskWarning({ text }: { text: string }) {
  const found = riskWarnings(text);
  if (found.length === 0) return null;
  return (
    <Card warn>
      <T>Dikkat: yasaklı veya riskli ürün olabilir: {found.map((w) => `${w.category} (${w.words.join(', ')})`).join('; ')}.</T>
    </Card>
  );
}
