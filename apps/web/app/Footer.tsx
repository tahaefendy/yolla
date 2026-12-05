import Link from 'next/link';
import { Logo } from './Header';
import { SITE } from './lib/site';
import './footer.css';

const COLUMNS: { title: string; links: [string, string][] }[] = [
  {
    title: 'Keşfet',
    links: [
      ['/#nasil', 'Nasıl çalışır?'],
      ['/#planla', 'Hemen deneyin'],
      ['/#sorular', 'Sık sorulan sorular'],
    ],
  },
  {
    title: 'Hesap',
    links: [
      ['/giris', 'Giriş yap'],
      ['/giris?kayit=1', 'Kayıt ol'],
      ['/panel', 'Panelim'],
      ['/panel/bakiye', 'Bakiye'],
    ],
  },
];

const CONTACT: [string, string, string][] = [
  ['E-posta', SITE.email, `mailto:${SITE.email}`],
  ['Telefon', SITE.phone, `tel:${SITE.phone.replace(/\s/g, '')}`],
  ['Adres', SITE.address, ''],
];

const SOCIAL: [string, string, string][] = [
  ['Instagram', SITE.social.instagram, 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm5 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm5-1.5h.01'],
  ['X', SITE.social.x, 'M4 4l16 16M20 4 4 20'],
  ['LinkedIn', SITE.social.linkedin, 'M5 9v11M5 4.5v.01M10 20V9m0 4a4 4 0 0 1 8 0v7'],
  ['YouTube', SITE.social.youtube, 'M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Zm7 1v6l5-3Z'],
];

/** Sayfa sonu: davet kartı, bağlantılar ve kaynak bilgileri. `compact` iç sayfalarda davet kartını gizler. */
export default function Footer({ compact }: { compact?: boolean }) {
  return (
    <footer className={compact ? 'site-footer compact' : 'site-footer'}>
      {!compact && (
      <div className="footer-cta">
        <div>
          <p className="footer-kicker">Paketiniz bugün yola çıksın</p>
          <p className="footer-big">Yol zaten oraya gidiyor. Siz de katılın.</p>
        </div>
        <div className="footer-cta-actions">
          <Link className="button" href="/giris?kayit=1&rol=sender">
            Gönderi yolla
          </Link>
          <Link className="button secondary" href="/giris?kayit=1&rol=driver">
            Sürücü ol, kazan
          </Link>
        </div>
      </div>
      )}

      <div className="footer-main">
        <div className="footer-brand">
          <Logo />
          <p>Gönderileri aynı yöne giden sürücülerle buluşturan, Türkiye içi eşleşme denemesi.</p>
          <p className="footer-note">Deneme sürümü: şu anda gerçek gönderi taşınmıyor ve ücret alınmıyor.</p>
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <p className="footer-title">{c.title}</p>
            <ul>
              {c.links.map(([href, text]) => (
                <li key={href}>
                  <Link href={href}>{text}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <div className="footer-contact">
          <p className="footer-title">İletişim</p>
          <dl>
            {CONTACT.map(([label, value, href]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{!value ? 'Yakında' : href ? <a href={href}>{value}</a> : value}</dd>
              </div>
            ))}
          </dl>
          <ul className="footer-social" aria-label="Sosyal medya">
            {SOCIAL.map(([name, url, d]) => {
              const icon = (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={d} />
                </svg>
              );
              return (
                <li key={name}>
                  {url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={name}>
                      {icon}
                    </a>
                  ) : (
                    <span role="img" aria-label={`${name} (yakında)`} title={`${name} · yakında`}>
                      {icon}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Yolla</span>
        <span>Harita verisi © OpenStreetMap katkıcıları · İlçe konumları GeoNames (CC BY 4.0)</span>
      </div>
    </footer>
  );
}
