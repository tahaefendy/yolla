'use client';

import Link from 'next/link';
import { quoteFee } from '../../../../packages/core/src/pricing.ts';
import { SIZES, estimate, type Draft } from '../lib/draft';
import { formatTL } from '../lib/money';
import { pointFor } from '../lib/places';

/**
 * Özet adımındaki çağrı kartı: ücreti (gönderici) veya kazancı (sürücü) sunucudaki formülle,
 * kaba mesafe tahmininden gösterir ve kayda yönlendirir. Gerçek ilanlar aşağıdaki önerilerde listelenir.
 */
export default function SampleOffers({ draft, href }: { draft: Draft; href: string }) {
  const km = Math.max(estimate(pointFor(draft.from, draft.fromDistrict), pointFor(draft.to, draft.toDistrict)).km, 10);
  const fee = (size: keyof typeof SIZES) => quoteFee(km, SIZES[size].kg, SIZES[size].liters).amount;

  if (draft.role === 'sender') {
    const amount = fee(draft.size || 'small');
    return (
      <section className="samples" aria-labelledby="teklif-cagri">
        <p className="samples-kicker">Tahmini taşıma ücreti</p>
        <h3 id="teklif-cagri" className="samples-amount">
          {formatTL(amount)}
        </h3>
        <ul className="perks">
          <li>Yolu uyan sürücüleri puanı ve güven seviyesiyle görürsünüz.</li>
          <li>Beğendiğinizi seçer, ücreti deneme bakiyenizden ödersiniz; gerçek para alınmaz.</li>
          <li>Paket, alıcının verdiği teslim koduyla teslim edilir.</li>
        </ul>
        <Link className="button wide-button" href={href}>
          Teklifi seç, öde ve gönderini yolla →
        </Link>
        <a className="samples-link" href="#oneriler">
          Bu güzergâha uyan sürücüleri aşağıda görün ↓
        </a>
      </section>
    );
  }

  return (
    <section className="samples" aria-labelledby="teklif-cagri">
      <p className="samples-kicker">Bu yolda bir gönderi size kazandırır</p>
      <h3 id="teklif-cagri" className="samples-amount">
        {formatTL(fee('small'))} – {formatTL(fee('large'))}
      </h3>
      <ul className="perks">
        <li>Küçük koliden büyük koliye; ücret mesafe ve boyuta göre hesaplanır.</li>
        <li>Zaten gideceğiniz yolda, belirlediğiniz sapma sınırı içinde.</li>
        <li>Gelen gönderiyi kabul etmek ya da reddetmek sizin elinizde.</li>
      </ul>
      <Link className="button wide-button" href={href}>
        Gönderiyi al ve para kazan →
      </Link>
      <a className="samples-link" href="#oneriler">
        Yolunuza uyan gönderileri aşağıda görün ↓
      </a>
    </section>
  );
}
