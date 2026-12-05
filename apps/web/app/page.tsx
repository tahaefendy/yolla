import Footer from './Footer';
import Header from './Header';
import type { ReactNode } from 'react';
import Globe from './home/Globe';
import IntroFilm from './home/IntroFilm';
import RoleCta from './home/RoleCta';
import TripPlanner from './home/TripPlanner';
import './home/home.css';

const icon = (path: ReactNode) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {path}
  </svg>
);

const check = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m5 12 5 5L20 7" />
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
    text: 'Gönderici sürücüye, sürücü de gönderiye teklif gönderebilir; karşı taraf kabul eder veya reddeder.',
    icon: icon(<path d="m4 13 5 5L20 6" />),
  },
];

const WHY = [
  {
    title: 'Göndericiler için',
    icon: icon(<path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10" />),
    points: [
      'Paketiniz o gün aynı yöne giden biriyle yola çıkar.',
      'Ücret mesafeye ve paket boyutuna göre baştan belli.',
      'Yolu en iyi uyan sürücüleri puanıyla görür, birini seçersiniz.',
    ],
  },
  {
    title: 'Sürücüler için',
    icon: icon(<path d="M5 16v3m14-3v3M3 16v-4l2.5-6h13L21 12v4H3Zm0-4h18M7 14h.01M17 14h.01" />),
    points: [
      'Zaten gideceğiniz yolda boş bagajınızı değerlendirin.',
      'Ne kadar sapabileceğinizi siz belirlersiniz.',
      'Gelen gönderiyi kabul etmek ya da reddetmek sizin elinizde.',
    ],
  },
  {
    title: 'Güven için',
    icon: icon(<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Zm-3 9 2 2 4-4" />),
    points: [
      'Herkesin kimliği yönetici tarafından onaylanır.',
      'Paket, alıcının verdiği teslim koduyla teslim edilir.',
      'Her teslimattan sonra puan verilir; sorun bildirebilir, engelleyebilirsiniz.',
    ],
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
      <main id="icerik" className="home">
        <section className="hero2" aria-labelledby="tanitim">
          <div className="hero-grid" aria-hidden="true" />
          <div className="hero-copy">
            <a className="eyebrow-pill" href="#planla">
              <b>Deneme</b> Türkiye’nin 81 ili arasında <span aria-hidden="true">→</span>
            </a>
            <h1 id="tanitim">Paketin, zaten o şehre giden biriyle yola çıksın.</h1>
            <p className="hero-sub">Yolla, gönderileri aynı yöne giden sürücülerle buluşturur.</p>
            <div className="hero-actions">
              <RoleCta role="sender" className="button hero-btn">
                Gönderi yolla <span aria-hidden="true">→</span>
              </RoleCta>
              <RoleCta role="driver" className="button secondary hero-btn">
                Sürücü ol, kazan
              </RoleCta>
            </div>
            <ul className="hero-points">
              <li>{check} Kimliği onaylı üyeler</li>
              <li>{check} Teslim kodu ile teslim</li>
              <li>{check} Ücret baştan belli</li>
            </ul>
          </div>
          <div className="hero-visual">
            <div className="globe-glow" aria-hidden="true" />
            <Globe />
            <p className="float-chip chip-a" aria-hidden="true">
              <span className="pulse" /> Aynı gün teslim seçeneği
            </p>
            <p className="float-chip chip-b" aria-hidden="true">
              <span className="pin">⌁</span> Yol üstündeki sürücüler
            </p>
          </div>
        </section>

        <section className="band" id="nasil" aria-labelledby="nasil-baslik">
          <header className="section-head">
            <span className="eyebrow-pill">
              <b>Nasıl çalışır</b> 30 saniyede
            </span>
            <h2 id="nasil-baslik">Dört adımda paketiniz yolda</h2>
            <p>Gönderici ve sürücü aynı güzergâhta buluşur; gerisini teslim kodu ve puanlar halleder.</p>
          </header>
          <div className="bento">
            <div className="bento-film">
              <IntroFilm />
            </div>
            {STEPS.map((s, i) => (
              <article key={s.title} className="bento-card">
                <span className="icon-box">{s.icon}</span>
                <span className="step-no">0{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="band" id="neden" aria-labelledby="neden-baslik">
          <header className="section-head">
            <span className="eyebrow-pill">
              <b>Neden Yolla</b> herkes kazanır
            </span>
            <h2 id="neden-baslik">Yolla ne işe yarar?</h2>
            <p>Boş koltuk ve bagajlar, şehirler arası gönderilerle buluşur.</p>
          </header>
          <div className="features">
            {WHY.map((w) => (
              <article key={w.title} className="feature">
                <span className="icon-box">{w.icon}</span>
                <h3>{w.title}</h3>
                <ul>
                  {w.points.map((p) => (
                    <li key={p}>
                      {check}
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="band planner-band" id="planla" aria-labelledby="planla-baslik">
          <header className="section-head">
            <span className="eyebrow-pill">
              <b>Hemen deneyin</b> kayıt gerekmez
            </span>
            <h2 id="planla-baslik">Nereden nereye?</h2>
            <p>Soruları tek tek yanıtlayın; sonunda tahmini ücreti ve güzergâhınıza uyan ilanları görün.</p>
          </header>
          <TripPlanner />
          <p className="muted trial">
            Deneme sürümü: şu anda gerçek gönderi taşınmıyor ve ücret alınmıyor. Taşıma, hukuki görüş ve gerekli yetkiler
            tamamlanmadan açılmayacak.
          </p>
        </section>

        <section className="band faq-band" id="sorular" aria-labelledby="sorular-baslik">
          <header className="section-head left">
            <span className="eyebrow-pill">
              <b>SSS</b> merak edilenler
            </span>
            <h2 id="sorular-baslik">Sık sorulan sorular</h2>
            <p>Deneme sürümüyle ilgili en çok merak edilenler.</p>
          </header>
          <div className="faq">
            {QUESTIONS.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
