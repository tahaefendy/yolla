# Yolla

İstanbul–Erzurum koridorunda sürücü–gönderici eşleştirme MVP'si.

**Gerçek gönderi kapalıdır ve gerçek para hareketi yoktur.** Gerekli izinler gelmeden `REAL_SHIPMENTS=true` yapılmaz.

Nerede olduğumuz ve kalanlar: [docs/DURUM.md](docs/DURUM.md) · Güvenlik: [docs/GUVENLIK.md](docs/GUVENLIK.md) · Sunucu: [deploy/README.md](deploy/README.md)

## Çalıştırma

Node.js 24.7 veya üstü gerekir.

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

Tek komutla API ve siteyi birlikte başlatmak için `baslat.bat` dosyasına çift tıklayın veya:

```powershell
npm run baslat
```

`Ctrl+C` ikisini de kapatır. Ayrı ayrı başlatmak isterseniz:

```powershell
npm run api
```

İkinci bir terminalde:

```powershell
npm run web
```

Site: http://127.0.0.1:3000 · API: http://127.0.0.1:4000/api/health

Örnek sürücü ve yolculuk eklemek için (API açıkken). İlk çalıştırma sürücüyü kaydeder; kimliğini `/yonetim` sayfasında onayladıktan sonra yeniden çalıştırınca yolculuk eklenir:

```powershell
node scripts/seed.mjs
```

Her ilden 3 farklı ile toplu sahte yolculuk, gönderi ve teklif eklemek için (API kapalıyken): `npm run test-verisi` · silmek için `npm run test-verisi -- --sil`. Veri dosyasının yedeği `backups/` altına alınır.

Testler: `npm test` · Tip denetimi: `npm run typecheck` · Web derlemesi: `npm run build:web`

## Mobil uygulama

Ayrı bir projedir (`apps/mobile`). Android öykünücüsü açıkken:

```powershell
cd apps/mobile; npm install; npm run android
```

Öykünücü API'ye `10.0.2.2:4000` üzerinden erişir. Geliştirme API'si yalnızca bu bilgisayara açıktır; gerçek telefon için yayındaki https adresleri `EXPO_PUBLIC_API_URL` ve `EXPO_PUBLIC_WEB_URL` ile verilir. Kayıt ve belge gönderimi web sitesinden yapılır. Denetim: `npm run typecheck`, `npm run bundle`.

## Yönetici hesabı

Panel: http://127.0.0.1:3000/yonetim (ana sayfanın altındaki "Yönetici paneli" bağlantısı). Yönetici giriş yapınca doğrudan buraya gelir.

`.env` içinde `ADMIN_EMAIL` değerini kendi adresiniz yapın, API'yi yeniden başlatın, sonra o adresle kayıt olup doğrulayın. Yetki yalnızca doğrulama anında verilir.

## Kimlik doğrulama

Kayıt, kimlik bilgileri olmadan tamamlanmaz. **Her kayıt ve her yeniden başvuru yönetici onayıyla sonuçlanır**; otomatik onay veya ret yoktur. Yönetici `/yonetim` > Kimlik onayı sekmesinde onaylayana kadar kullanıcı giriş yapıp durumunu görebilir, ancak ilan, yolculuk, eşleşme, teklif, iletişim bilgisi ve teslim kapalıdır. Onayı sonradan düşen hesapta (yeniden başvuru, süresi dolan sürücü belgesi) da bunlar kapanır. Yönetici kendi başvurusuna karar veremez.

| Kimden | İstenen |
| --- | --- |
| Herkes | Ad, soyad, T.C. kimlik no, kimlik seri no, doğum tarihi, e-posta, telefon |
| Yalnızca sürücü | Belge no, sınıf, veriliş ve geçerlilik tarihi, belgenin iki yüzü, 5 yönlü selfie |

- E-posta yalnızca gmail.com, hotmail.com(.tr), outlook.com(.tr) ve icloud.com olabilir; "+" takma adı kabul edilmez. Telefon Türkiye cep numarası olmalıdır. Liste ve kurallar `packages/core/src/contact.ts`. Eski hesaplar giriş yapmaya devam eder; yeni yönetici kaydı için `ADMIN_EMAIL` de bu sağlayıcılardan olmalıdır.
- Sistem T.C. kimlik numarasının yalnızca biçimini ve denetim hanelerini kontrol eder. Nüfus kaydı sorgusu bağlı değildir: NVİ'nin herkese açık doğrulama servisi dışarıya kapalıdır, KPS kurumsal başvuru ve protokol ister. Bağlanacağı yer `apps/api/src/identity.ts` içindeki `Registry` arayüzüdür. Bağlanınca sorgu sonucu (eşleşti / eşleşmedi / sorgulanamadı) yalnızca yöneticiye bilgi olarak gösterilir, kullanıcıya söylenmez. Yönetici nüfus kaydıyla eşleşmeyen başvuruyu onaylayamaz, yalnızca reddedebilir.
- Aynı T.C. kimlik no **veya** aynı seri no ile ikinci hesap açılamaz. İkisi de anahtarlı özet (HMAC) olarak saklanır; eski kayıtların seri no özeti açılışta şifreli veriden hesaplanır. Kimliği yalnızca e-postası doğrulanmış, silinmemiş, başvurusu bekleyen veya onaylı hesap tutar (askıdaki hesap da tutar; nüfus kaydıyla eşleşmeyen bekleyen başvuru tutmaz). Aynı kimlikle iki doğrulanmamış kayıt varsa önce doğrulayan hesabı alır. Kendi hesabında yeniden başvuru serbesttir. Mevcut çakışan kayıtlar silinmez; yönetici ikinci hesabı, diğer başvuru reddedilmeden onaylayamaz.
- Kimlik başvurusu adres başına saatte 10 ile sınırlıdır; sorgu bağlıyken aynı kimlik numarasına günde en çok 5 sorgu yapılır.
- Selfie karelerini tarayıcı 3 saniyelik geri sayımlarla kendisi çeker; başın istenen yöne döndüğünü denetlemez.
- Kimlik bilgileri ve belge görselleri `DATA_KEY` ile şifrelenir. Anahtar kaybolursa veriler okunamaz.

## Yönetim paneli

`/yonetim`: özet, kullanıcılar (arama, filtre, ayrıntı, ad / telefon / e-posta / rol düzenleme, askı, kimlik kararı, bakiye düzeltme), siparişler, yolculuklar, teklifler, bakiye (çekim talepleri, bakiyeler, yüklemeler, defter), kimlik onayı, şikayetler, işlem günlüğü. Değişiklik yapan işlemler gerekçe ister ve günlüğe yazılır. Yetkiyi API denetler. Yönetici hesapları panelden düzenlenemez, yönetici rolü verilemez; yönetici kendi başvurusuna, bakiyesine ve çekim talebine karar veremez.

| Kayıt | İzin verilen durum değişiklikleri |
| --- | --- |
| Sipariş (gönderi) | açık / eşleşti → iptal; eşleşti → açık (paket teslim alınmamışsa); iptal → açık (alım aralığı geçmemişse); eşleşti → teslim edildi (yalnızca `REAL_SHIPMENTS=true`; bloke ücret sürücüye geçer) |
| Yolculuk | aktif → iptal; aktif → tamamlandı (çıkış zamanı geçmiş, teslim bekleyen kabul yok); iptal → aktif (çıkış zamanı gelecekte) |
| Teklif | bekleyen / kabul edilmiş → iptal (bloke ücret iade edilir; paket teslim alınmışsa gönderi de kapanır) |
| Bloke taşıma ücreti | bloke → göndericiye iade; bloke → sürücüye aktarma (yalnızca `REAL_SHIPMENTS=true`). Taraf olan yönetici çözemez |
| Puan yorumu | görünür ↔ gizli (puan ortalamada kalır) |
| Çekim talebi | bekliyor → onaylandı → ödendi; bekliyor / onaylandı → reddedildi (tutar iade) |

## Bakiye (test modu)

**Gerçek para hareketi yoktur.** `/panel/bakiye`: gönderici ve sürücü bakiye yükler, görür ve kullanılabilir bakiyesi için yönetici onaylı çekim talebi açar (silme talebi beklerken asgari tutarın altında kalan bakiyenin tamamı çekilebilir). Ödeme sağlayıcısı yalnızca `DEV_MODE=true` iken bağlanan sahte sağlayıcıdır: `/odeme/test` ekranı iyzico ödeme sayfasının yerini tutar, kart bilgisi istemez, dış istek yapmaz. Yayın modunda yükleme kapalıdır. iyzico'ya geçiş adımları `apps/api/src/payments.ts` başındaki nottadır.

- Tutarlar kuruş cinsinden tam sayıdır; bakiye değişmez defter satırlarının toplamıdır ve eksiye düşemez.
- Yükleme sonucu sunucudan sağlayıcıya sorulur; aynı ödeme bir kez işlenir.
- Sınırlar: tek yükleme 10 – 5.000 TL, bakiye üst sınırı 20.000 TL, en az çekim 50 TL, tek düzeltme en çok 10.000 TL.
- Çekimde tutar bloke edilir. Havale elle yapılır; panelde yalnızca "ödendi" olarak kaydedilir. IBAN şifreli saklanır, tam hali her görüntülemede günlüğe yazılır.
- Bakiyesi, açık çekim talebi veya sonuçlanmamış ödemesi olan hesap silinemez.
- Platform komisyonu yoktur. Taşıma ücreti aşağıdaki kurallarla yalnızca bu test bakiyesi üzerinde hareket eder.

## Taşıma ücreti ve iptal

Ücreti sunucu hesaplar ve göndericiye ilan kaydedilmeden gösterir; formül ve değerler yalnızca `packages/core/src/pricing.ts` içindedir:

`ücret = (50 TL + 0,60 TL × yol km) × boyut yüzdesi`, tam TL'ye yuvarlanır, en az 75 TL, en çok 5.000 TL.

| Boyut | Üst sınır | Yüzde |
| --- | --- | --- |
| Zarf | 0,5 kg · 2 L | 100 |
| Küçük koli | 3 kg · 15 L | 130 |
| Orta koli | 10 kg · 50 L | 180 |
| Büyük koli | 25 kg · 120 L | 260 |
| Çok büyük | üstü | 400 |

Örnek: küçük koli, 850 km → (50 + 510) × 1,3 = 728 TL.

- Teklif iki yönlüdür: gönderici bir yolculuğa teklif gönderir ya da sürücü bir gönderiye "ben taşırım" der; karşı taraf kabul eder veya reddeder. Hangi yönde olursa olsun, kabul anında ücret göndericinin bakiyesinden bloke edilir. Bakiye yetmezse kabul olmaz ve göndericiye bildirim gider. Aynı yolculuk-gönderi çiftine tek teklif vardır.
- Teslim onayında bloke tutar sürücüye geçer.
- İptalde kesinti yoktur; tutarın tamamı göndericiye döner. Sürücünün tahmini alıma 24 saatten az kala vazgeçmesi (paketi görüp reddetme dahil) yalnızca güven puanını ve rozetlerini 180 gün etkiler.
- Paket teslim alındıktan sonra iptali yalnızca yönetici yapar. Şikayette yönetici bloke tutarı iade eder veya sürücüye aktarır.
- Bloke yalnızca ödeme sağlayıcısı bağlıyken (`DEV_MODE=true` sahte sağlayıcı) veya `REAL_SHIPMENTS=true` iken uygulanır. Ücreti olmayan eski gönderiler ücretsiz işler.

## Teslimat, güven ve bildirimler

| Özellik | Kural |
| --- | --- |
| Fotoğraf kanıtı | Alımda ve teslimde zorunlu; yalnızca teklifin iki tarafı ve yönetici görür (yönetici görüntülemesi günlüğe yazılır) |
| Canlı konum | Yalnızca paket taşınırken, sürücü açıkça başlatınca, web sayfası açıkken. Yalnızca son konum tutulur; durdurunca, teslimde ve iptalde silinir |
| Takip bağlantısı (`/takip#…`) | Gönderici oluşturur; 72 saat geçerli, teslimden sonra en çok 24 saat; yenisi eskisini kapatır; gönderici ve yönetici iptal eder. Aşama ve yaklaşık konum dışında bilgi vermez |
| Puan ve yorum | Yalnızca teslimden sonra, iki taraf birer kez; yönetici yorumu gizleyebilir |
| Güven seviyesi ve rozetler | Onaylı kimlik, geçerli belge, teslimat sayısı, puan ve son dakika iptallerinden hesaplanır (`packages/core/src/trust.ts`) |
| Araç profili | Araç tipi ve bagaj kapasitesi; yolculuk kapasitesi ve eşleştirme bunu aşamaz |
| Ara durak | En çok 5; çıkıştan önce değiştirilebilir, kabul edilmiş gönderiler yeni güzergâha uymalıdır |
| Riskli ürün uyarısı | İlan metnindeki sözcüklere bakar; engellemez, beyanın yerine geçmez (`packages/core/src/risk.ts`) |
| Bildirim ve güzergâh alarmı | Yalnızca uygulama içi bildirim bu özellikler için eklendi (SMS, e-posta veya web push eklenmedi). Kişi başı en çok 5 alarm |

### Yerelde ne denenebilir

`REAL_SHIPMENTS=false` ve `DEV_MODE=true` ile: boyut seçici, ücret gösterimi, riskli ürün uyarısı, ara duraklar ve harita, araç profili, rozetler, alarmlar, bildirimler, bakiye yükleme, kabulde bloke, iptalde iade, yönetici iadesi.

Alım/teslim fotoğrafı, teslim kodu, ücretin sürücüye geçmesi, canlı konum, takip bağlantısı ve puanlama **bu ayarla açılmaz**. Bunlar `npm test` içindeki `apps/api/test/delivery.test.ts` ile, gerçek gönderi bayrağı yalnızca bellek içi test sunucusunda açılarak denenir. Yayında veya gerçek veriyle bayrak açılmaz.

Mobil uygulamada: ücret, boyut seçici, uyarı, ara durak (yeni yolculukta), güven bilgisi, fotoğraflı alım/teslim, puanlama ve bildirim listesi vardır. Araç profili, kayıtlı yolculukta durak düzenleme, güzergâh alarmı, bakiye, canlı konum, takip bağlantısı ve güzergâh haritası yalnızca web sitesindedir.

## Yapı

| Klasör | İçerik |
| --- | --- |
| `packages/core` | Alan tipleri, rota sağlayıcısı (OSRM veya tahmin), eşleştirme motoru |
| `apps/api` | HTTP API (Node), JSON dosyası veya PostgreSQL depo |
| `apps/web` | Next.js: `/`, `/giris`, `/panel`, `/panel/bakiye`, `/hesap`, `/bildirimler`, `/takip` (oturumsuz), `/yonetim`, `/odeme/test` (yalnızca geliştirme) |
| `apps/mobile` | Expo (React Native) uygulaması |
| `db/schema.sql` | PostgreSQL + PostGIS şeması |
| `deploy` | Docker Compose, ters vekil, OSRM hazırlığı, yedek |

## Eşleştirme

Ana sayfada, giriş yapmadan: "Gönderi göndereceğim" diyene güzergâhından geçen sürücüler, "Yola çıkacağım" diyene güzergâhına uyan gönderiler önerilir (yalnızca il / ilçe, gün, boyut, ücret, güven seviyesi). Teklif göndermek onaylı hesap ister.

**Yol üzerinde eşleştirme** (`packages/core/src/onroute.ts`): yolculuğun ara duraklarıyla birlikte yol çizgisi alınır; alım ve teslim noktası çizgiye aynı yönde izdüşürülür. İki nokta da yola 10 km'den yakınsa "yol üzerinde" işaretlenir (ör. Ankara→İstanbul yolcusu, Bolu→Düzce gönderisi). Sapma, yoldan uzaklığın gidiş dönüşü × 1,25 olarak tahmin edilir ve sürücünün sapma sınırını aşamaz. Ters yöndeki gönderi eşleşmez. Yol çizgisi yol sunucusundan (`OSRM_URL`; geliştirmede herkese açık deneme sunucusu) gelir ve bellekte tutulur. Yol sunucusu yoksa veya yanıt vermezse eski kuş uçuşu tahmini kullanılır: yol kıvrımlarındaki gönderiler kaçabilir veya yoldan uzak olanlar uygun görünebilir, "yol üzerinde" işareti konmaz.

Zorunlu koşullar: kendi gönderisi olmaması, aktif yolculuk, açık gönderi, yasaklı yük beyanı, kalan ağırlık ve hacim, en fazla sapma, alım aralığı, son teslim.

Puan (0–100). Plan "dört bileşen" diyor ama adlarını vermiyor; aşağıdaki seçim bir **varsayımdır**:

| Bileşen | Ağırlık |
| --- | --- |
| Sapma | 40 |
| Zaman uyumu | 25 |
| Yol örtüşmesi | 20 |
| Kapasite payı | 15 |

## API uçları

- Açık: `GET /api/health`, `GET /api/corridor`
- Hesap: `POST /api/auth/register | verify | login | logout | forgot | reset`, `POST /api/identity`, `GET /api/me`, `POST /api/account/delete`, `POST /api/push-tokens`, `GET /api/blocks`, `POST /api/blocks/:id/remove`
- Sürücü: `POST /api/trips`, `GET /api/trips/mine`, `POST /api/trips/:id/cancel | stops`, `POST /api/offers/:id/decision | refuse | pickup | deliver | tracking | location`, `POST /api/vehicle`
- Gönderici: `POST /api/quote`, `POST /api/shipments`, `GET /api/shipments/mine`, `POST /api/shipments/:id/cancel | photo | offers`, `GET /api/shipments/:id/matches`, `POST /api/offers/:id/share-link`, `POST /api/offers/:id/share-link/revoke`
- İki taraf: `GET /api/offers`, `GET /api/shipments/:id/photo`, `GET /api/offers/:id/proofs/pickup | delivery`, `POST /api/offers/:id/rating | complaints | block`
- Bildirim, alarm, güven: `GET /api/notifications`, `POST /api/notifications/read`, `GET | POST /api/alarms`, `POST /api/alarms/:id/remove`, `GET /api/me/trust`
- Oturumsuz takip: `POST /api/track` (anahtar istek gövdesinde)
- Bakiye: `GET /api/wallet`, `POST /api/wallet/topups`, `POST /api/wallet/topups/:id/complete`, `POST /api/wallet/withdrawals`, `POST /api/wallet/withdrawals/:id/cancel`; yalnızca test sağlayıcısında `GET | POST /api/payments/test/:id`
- Yönetici (okuma): `GET /api/admin/overview | users | users/:id | listings | offers | complaints | ratings | audit | verifications | finance | ledger | payments | withdrawals`
- Yönetici (işlem): `POST /api/admin/users/:id/profile | suspension | balance | identity | verification`, `POST /api/admin/shipments/:id/status | cancel`, `POST /api/admin/trips/:id/status | cancel`, `POST /api/admin/offers/:id/cancel | escrow`, `POST /api/admin/offers/:id/tracking/revoke`, `POST /api/admin/ratings/:id/visibility`, `POST /api/admin/payments/:id/check`, `POST /api/admin/withdrawals/:id/iban | decision | paid`, `POST /api/admin/complaints/:id/resolve`
