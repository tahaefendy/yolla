import Link from 'next/link';
import { Logo } from './Header';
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
  {
    title: 'Yolla',
    links: [['/yonetim', 'Yönetici paneli']],
  },
];

/** Sayfa sonu: davet kartı, bağlantılar ve kaynak bilgileri. */
export default function Footer() {
  return (
    <footer className="site-footer">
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
      </div>

      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Yolla</span>
        <span>Harita verisi © OpenStreetMap katkıcıları · İlçe konumları GeoNames (CC BY 4.0)</span>
      </div>
    </footer>
  );
}
