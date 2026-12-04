import Link from 'next/link';
import type { ReactNode } from 'react';
import Header from './Header';
import TripPlanner from './home/TripPlanner';

const icon = (path: ReactNode) => (
  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {path}
  </svg>
);

const STEPS = [
  {
    title: 'Güzergâhı seçin',
    text: 'Nereden nereye ve hangi gün olduğunu söyleyin.',
    icon: icon(<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.800 12 21 12 21Zm0-9a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z" />),
  },
  {
    title: 'Ayrıntıları girin',
    text: 'Gönderici paket boyutunu, sürücü aracındaki boş yeri belirtir.',
    icon: icon(<path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10" />),
  },
  {
    title: 'Hesap açın',
    text: 'Kimlik bilgilerinizi girin; sürücülerden ayrıca ehliyet ve selfie istenir. Yönetici onaylar.',
    icon: icon(<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0" />),
  },
  {
    title: 'Eşleşin',
    text: 'Uygun yolculuklar 100 üzerinden puanlanır; sürücü kabul eder veya reddeder.',
    icon: icon(<path d="m4 13 5 5L20 6" />),
  },
];

const QUESTIONS = [
  ['Neden kimlik bilgisi isteniyor?', 'Güvenlik için. Bilgiler şifreli saklanır, yalnızca yönetici görür; yasaklı madde gibi bir olayda avukatlara ve yetkili birimlere iletilebilir.'],
  ['Şu an gerçekten gönderi taşınıyor mu?', 'Hayır. Bu bir eşleşme denemesi: gerçek gönderi taşınmaz ve ücret alınmaz.'],
  ['Hangi yollarda çalışıyor?', 'Türkiye içindeki 81 il ve ilçeleri arasında. Yurt dışı yok.'],
  ['İletişim bilgim kimlere görünür?', 'Deneme süresince taraflara telefon ve e-posta paylaşılmaz; yalnızca ad görünür.'],
  ['Puan neye göre hesaplanıyor?', 'Sapma mesafesi, zaman uyumu, yol örtüşmesi ve kapasiteye göre.'],
  ['Mesafe ve süre kesin mi?', 'Hayır. Ana sayfadaki değerler il veya ilçe merkezleri arasında kuş uçuşu mesafeden yapılan kaba tahmindir.'],
];

export default function Home() {
  return (
    <>
      <Header />
      <main id="icerik" style={{ padding: 0 }}>
        <div className="hero">
          <div>
            <h1>Gönderiniz, zaten o yöne giden biriyle.</h1>
            <p className="lead">Türkiye’nin illeri arasında sürücü ve göndericiyi buluşturmayı deniyoruz.</p>
          </div>
          <TripPlanner />
          <p className="muted" style={{ margin: 0 }}>
            Deneme sürümü: şu anda gerçek gönderi taşınmıyor ve ücret alınmıyor. Taşıma, hukuki görüş ve gerekli yetkiler
            tamamlanmadan açılmayacak.
          </p>
        </div>

        <section className="band" id="nasil">
          <h2>Nasıl çalışır?</h2>
          <ol className="howto">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="num">0{i + 1}</span>
                {s.icon}
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <div className="band split">
          <section id="sorular">
            <h2>Sık sorulan sorular</h2>
            <div className="faq">
              {QUESTIONS.map(([q, a]) => (
                <details key={q}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>
          <section className="card join">
            <h2>Hemen başlayın</h2>
            <p>Gönderici veya sürücü olarak hesap açın; kimliğiniz onaylanınca ilan ekleyebilirsiniz.</p>
            <div className="actions">
              <Link className="button" href="/giris?kayit=1">
                Kayıt ol
              </Link>
              <Link className="button secondary" href="/giris">
                Giriş yap
              </Link>
            </div>
          </section>
        </div>
      </main>
      <footer>
        <p>
          <strong>Yolla</strong> · Türkiye içi eşleşme denemesi
        </p>
        <p>Harita verisi © OpenStreetMap katkıcıları · İlçe konumları GeoNames (CC BY 4.0)</p>
        <p>
          <Link href="/yonetim">Yönetici paneli</Link>
        </p>
      </footer>
    </>
  );
}
