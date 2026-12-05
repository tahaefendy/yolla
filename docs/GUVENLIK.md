# Güvenlik gözden geçirmesi

5 Aralık 2026. OWASP WSTG başlıklarına göre **kendi kodumuzun gözden geçirilmesi ve otomatik testler**. Bağımsız bir sızma testi değildir; yayın öncesi çalışan sunucuya karşı ayrıca test yapılmalıdır.

## Alınan önlemler

| Alan (WSTG) | Durum |
| --- | --- |
| Kimlik (IDNT) | Kayıt ve parola sıfırlama yanıtı hesabın varlığını söylemez; girişte hesap yokken de parola işlenir |
| Kimlik doğrulama (ATHN) | Argon2id, en az 10 karakter, IP başına deneme sınırı, adres başına kod sınırı, kod başına 5 deneme |
| Oturum (SESS) | Rastgele anahtar, sunucuda özet olarak saklanır, 7 gün; çıkış, askı, parola sıfırlama ve silmede iptal |
| Kimlik verisi (CRYP) | T.C. kimlik, seri no ve belge görselleri AES-256-GCM ile şifreli; yalnızca yönetici açabilir, her görüntüleme ve karar işlem günlüğüne yazılır; onaysız hesap ilan ve teklif açamaz |
| Tekrar hesap (BUSL) | Aynı T.C. kimlik no veya seri no (HMAC özeti) başka bir etkin hesaptaysa kayıt ve kimlik başvurusu reddedilir; doğrulama anında yeniden denetlenir; hata mesajı diğer hesabın e-postasını veya adını vermez; kimlik sahibine bildirilir |
| Yönetici onayı | Her kayıt ve yeniden başvuru yönetici onayına düşer; otomatik onay/ret yok. İlan, eşleşme, teklif, iletişim bilgisi ve teslim her istekte güncel onayı denetler. Yönetici kendi başvurusuna, nüfus kaydıyla eşleşmeyen veya kimliği başka hesapta olan başvuruya onay veremez. Nüfus sorgusu sonucu yalnızca yöneticiye görünür. Kimlik başvurusunda adres başına deneme sınırı, sorgu bağlıyken kimlik no başına günlük sınır |
| Yetki (ATHZ) | Rol denetimi ve nesne düzeyinde erişim (IDOR testleri) |
| Girdi (INPV) | Alan doğrulama, parametreli SQL, istek boyutu sınırı |
| E-posta ve telefon (IDNT, INPV) | Yeni adres (kayıt, yönetici e-posta değişikliği) yalnızca izinli sağlayıcılardan, "+" takma adı yok; Gmail noktalı / googlemail yazımları tek hesap sayılır ve kod sınırında tek adres. Telefon yalnızca Türkiye cep numarası, 05XXXXXXXXX saklanır. Kurallar `packages/core/src/contact.ts`, sunucuda zorunlu. Eski kayıtların girişi ve parola sıfırlaması etkilenmez |
| İş mantığı (BUSL) | Durum geçişleri, kapasite ve eşzamanlı kabul denetimi, ilan ve şikayet sınırları |
| Yönetici işlemleri (ATHZ, BUSL) | Her uç sunucuda yönetici rolü ister. Değişiklikler gerekçeli ve işlem günlüğünde. Yönetici hesapları düzenlenemez, yönetici rolü verilemez; yönetici kendi bakiyesine ve çekim talebine dokunamaz. E-posta değişince oturumlar ve eski kodlar iptal, iki adrese bildirim. Durum değişiklikleri yalnızca tanımlı geçişlerle |
| Ödeme ve bakiye (BUSL) | Tamsayı kuruş, değişmez defter (veritabanında tetikleyici ve tekil (tür, referans)), eksi bakiye yok. Ödeme sonucu sunucudan sorgulanır, bir kez işlenir. Gönderici ve sürücü yalnızca kendi kullanılabilir bakiyesini çeker (bloke ücret, açık çekim ve sonucu bekleyen yükleme bakiyede sayılmaz). Silme talebi bekleyen hesapta asgari tutarın altında kalan bakiyenin yalnızca tamamı çekilebilir. Çekimde bloke; askıdaki veya onaysız hesabın talebi onaylanamaz. IBAN şifreli, tam görüntüleme günlükte. Parası olan hesabın silme talebi onaylanamaz. Sahte sağlayıcı yayın modunda açılmaz; kart verisi hiç alınmaz |
| Taşıma ücreti blokesi (BUSL) | Tutarı sunucu hesaplar. Bakiye denetimi ile defter yazımı arasında bekleme yok; aynı bloke yalnızca bir kez iade veya aktarma ile kapanır (veritabanında kısmi tekil indeks). Süren taşıma veya blokesi olan hesap silinemez. Taraf olan yönetici blokeyi çözemez; çözüm gerekçeli ve günlükte |
| Teslimat kanıtı (ATHZ) | Alım ve teslim fotoğrafı yalnızca gerçek gönderi açıkken, taşıyan sürücüden alınır; yalnızca iki taraf ve yönetici görür, başkasına "yok" yanıtı; yönetici görüntülemesi günlükte. Geçersiz fotoğraf teslim kodu denemesi harcamaz |
| Konum ve takip bağlantısı (ATHZ, CLNT) | Konum yalnızca sürücünün açık izniyle ve paket taşınırken; yalnızca son konum, durunca silinir. Bağlantı anahtarı rastgele, sunucuda özet, süreli, iptal edilebilir; adresin # kısmında taşınır, API'ye gövdede gelir; geçersiz/süresi dolmuş/iptal aynı yanıtı alır; yanıtta ad, adres, içerik, ücret veya kimlik yok, konum yaklaşık 100 m'ye yuvarlanır. `geolocation` izni yalnızca kendi kaynağımıza |
| Puan, yorum, bildirim, alarm (ATHZ) | Puan yalnızca teslim edilen teklifin taraflarından, bir kez; yorumlar güven profilinde adsız; yönetici gizleme gerekçeli. Bildirim ve alarmlar yalnızca sahibine; alarm bildirimi ilan sahibini açıklamaz |
| Girişsiz öneriler (ATHZ, INFO) | `POST /api/public/suggestions`: yalnızca onaylı ve askıda olmayan hesapların açık ilanları; yanıtta yalnızca il / ilçe (sabit listeden; kullanıcının yazdığı etiket hiç dönmez), gün, boyut, tahmini ücret, güven seviyesi, yaklaşık sapma. Ad, iletişim, kimlik, ilan kimliği, açıklama, fotoğraf, tam koordinat ve saat yok. Eşleştirme ilanın ve sorgunun il / ilçe merkezleriyle yapılır (ardışık sorguyla tam nokta bulunamaz). IP başına 10 dakikada 60 arama, en çok 12 sonuç |
| Sürücü teklifi (ATHZ, BUSL) | Sürücü yalnızca kendi yolculuğundan, onaylıyken teklif gönderir; kararı yalnızca teklifi alan taraf verir; aynı yolculuk-gönderi çiftine yönü ne olursa olsun tek teklif; yolculuk başına en çok 20 yanıt bekleyen sürücü teklifi. Ücret her iki yönde yalnızca göndericinin kendi işlemiyle bloke edilir: sürücü teklifini ödeyip kabul eder; gönderici teklifini sürücü kabul edince teklif beklemede kalır (iletişim ve teslim kodu açılmaz) ve gönderici ödeyip onaylayınca kesinleşir. Her adımda onay, engel, süre, kapasite ve ilan durumu yeniden denetlenir; aynı gönderiyi kabul eden diğer sürücülerin teklifi kesinleşmede kapanır. Bakiyesi ücreti karşılamayan gönderici teklif gönderemez |
| Adres ve fotoğraf gizliliği (ATHZ, INFO) | Teklifin yönü ne olursa olsun sürücüye tam alım / teslim noktası ve paket fotoğrafı yalnızca teklif kesinleşince (`accepted` / `delivered`; ücretli gönderide gönderici ödeyince, bloke kapalıysa veya ücret yoksa sürücü kabul edince) verilir. Beklemede, ödeme beklerken ve kapanmış teklifte (ret, iptal, kabulden vazgeçme) yalnızca il / ilçe merkezi ve sabit listeden etiket döner, fotoğraf ucu "yok" der. Kural sunucuda (`context.ts` `unlocked`) |
| Sürücü başvurusu (ATHZ, CRYP) | Gönderici yalnızca onaylı kimliğiyle aynı T.C. kimlik numarasıyla başvurur; belgeler şifreli, başvuru ayrı tutulur, rol yalnızca yönetici onayıyla eklenir (yönetici kendi başvurusuna karar veremez). Ret gönderici onayını etkilemez ve belgeleri siler |
| Hesap silme (BUSL) | Doğrudan silme yok: parola ile talep, geri çekme, yönetici onayı veya gerekçeli ret (7 günlük süre panelde izlenir). Bekleyen ödeme, bloke ücret, açık çekim, bakiye, süren taşıma veya askı varken onay verilmez; denetim ile silme arasında bekleme yok. Talep, geri çekme ve karar işlem günlüğünde; kullanıcının gerekçesi silmede kaldırılır |
| Profil fotoğrafı (INPV, ATHZ) | JPEG/PNG doğrulaması, 512 KB sınırı, meta veri silme, sunucuda üretilen dosya adı. Yalnızca sahibi, yönetici ve açık veya tamamlanmış teklifin karşı tarafı görür (engel, askı ve kapanan teklifte kapanır); silmede dosya kaldırılır |
| Yol sunucusu (CONF) | Yanıtlar önbellekte; istekler sıralı ve sınırlı (herkese açık deneme sunucusunda en çok yaklaşık saniyede bir), art arda hatada ara verilir. Girişsiz aramadan yol sunucusuna yalnızca il / ilçe merkezleri gider; önbellekte olmayan `/api/road` isteği IP başına dakikada 60. `/api/road` en çok 10 sn bekler, sonra 504 döner (web vekilinin 30 sn sınırından önce); harita düz çizgiye düşer, istek sırada kalıp önbelleği doldurur |
| Kopya istek (BUSL) | Veri değiştiren her POST'ta aynı hesap (girişsizde IP) + yol + gövde özeti, biri işlenirken ve başarıdan sonra 1 sn (hatadan sonra 0,3 sn) içinde 409 alır; ilk gelen işlenir. Kopya parola/kod deneme hakkı harcamaz, genel IP sınırına sayılır. Bellekte en çok 10.000 özet anahtar. Salt okuma uçları kapsam dışı. Farklı isteklerin yarışı ayrıca her uçta, son beklemeden sonra yeniden denetlenir. Web ve mobil istemci süren özdeş POST'u yinelemez |
| Dosya yükleme | Yalnızca JPEG/PNG, boyut ve piksel sınırı, meta veri silme, sunucuda üretilen dosya adı, yetkili erişim |
| İstemci (CLNT) | CSP (yayında), çerçeve engeli, nosniff; API yalnızca JSON kabul eder, çerez kullanmaz |
| Yapılandırma (CONF) | Yayın modu eksik ayarla açılmaz; geliştirme modu yalnızca 127.0.0.1; vekilde HSTS |

## Bilinen açıklar ve sınırlar

- CSP, Next.js için `script-src 'unsafe-inline'` içeriyor. Web oturum anahtarı `sessionStorage`'da; XSS bulunursa okunabilir.
- Hız sınırları bellekte; API yeniden başlayınca sıfırlanır.
- Kopya istek koruması tek API sürecine özgüdür (`connectPostgres` ikinci süreci zaten engeller). Birden fazla örnekle yayın için ortak kilit (ör. veritabanı) ve uygulama düzeyindeki yarış denetimleri için veritabanı kısıtları gerekir. Koruma idempotency anahtarı değildir: pencereden sonra veya gövdesi farklı gelen yineleme yeni istek sayılır ve yalnızca ilgili ucun kendi denetimine takılır (ör. aynı tutarda ikinci çekim talebi, bakiye ve açık talep sınırı içinde kabul edilir).
- Yönetici için ikinci doğrulama adımı yok. Yönetici artık kullanıcı e-postasını ve bakiyesini de değiştirebildiği için ele geçirilen bir yönetici hesabının etkisi büyüktür. Bakiye düzeltmesinde ikinci yönetici onayı veya günlük toplam sınırı yok.
- Ödeme gerçek değildir. iyzico bağlanırken imza doğrulaması, form dönüş adresi, iade/itiraz ve süresi dolduktan sonra gelen başarılı ödemenin mutabakatı ayrıca yazılmalı ve test edilmeli.
- IBAN yalnızca biçim ve denetim basamağıyla kontrol edilir; sahibinin adı doğrulanmaz.
- Bakiye çekimi (gönderici dahil) karta iade değil, yönetici onaylı IBAN ödemesidir. Gerçek ödeme altyapısında yüklenip harcanmadan çekilen para için ödeme kuruluşu kuralları, karta iade zorunluluğu ve kara para denetimi ayrıca ele alınmalı.
- Kimliği onaylı olmayan (reddedilmiş veya yeniden onay bekleyen) ya da askıdaki hesap bakiye çekemez; bu hesapların bakiyesi için yöneticinin elle işlem yapması gerekir.
- Sürücü teklif kesinleşmeden tam adresi alamaz, ama sapma ve tahmini alım zamanı tam noktadan hesaplanır (durak değiştirerek tahmin denenebilir) ve göndericinin açıklamaya yazdığı adres görünür. Kesinleşip kapanan teklifte daha önce görülen bilgi geri alınamaz.
- Hesap silme talebinde 7 günlük süre yalnızca yönetici panelinde gösterilir; otomatik hatırlatma veya otomatik işlem yok. Askıdaki hesabın silme talebi onaylanamaz; yasal silme yükümlülüğü ayrıca değerlendirilmeli.
- Profil fotoğraflarında içerik denetimi yok; yöneticinin fotoğraf kaldırma işlemi de yok (hesap askıya alınınca fotoğraf başkalarına kapanır).
- Ödeme bekleyen kabul kapasite ayırmaz ve ödeme için ayrı bir süre sınırı yok (yolculuğun çıkış zamanına kadar). Ödeme anında kapasite dolmuşsa para alınmadan reddedilir.
- Telefon numarası doğrulanmıyor (yalnızca biçimi denetlenir; SMS yok). Eski kayıtlardaki geçersiz numaralar olduğu gibi kalır.
- E-posta tekrar denetimi uygulama düzeyindedir (veritabanında yalnızca birebir tekil). Sağlayıcıların kendi takma ad özellikleri (ör. Outlook / iCloud ek adresleri) yakalanamaz.
- Kimlik bilgisi nüfus kaydından doğrulanmıyor (sorgu arayüzü ve karar mantığı hazır, gerçek servis bağlı değil); selfie'de canlılık denetimi yok. Sahte belge ancak yönetici incelemesiyle yakalanır.
- Tekrar hesap engeli doğası gereği "bu kimlik no / seri no kayıtlı mı" bilgisini verir. Yanıt hangi hesap olduğunu söylemez ve deneme sınırlıdır; ama sınırlar bellekte ve IP başınadır, çok sayıda adresten yoklama tam engellenmez.
- Başkasının kimliğiyle başvurup onay bekleyen hesap, gerçek sahibinin kaydını yönetici o başvuruyu reddedene kadar engeller. Yönetici ekranı ortak kimlik no / seri no uyarısı gösterir.
- Tekrar hesap engeli veritabanı kısıtı değil, uygulama denetimidir (tek API süreci varsayımı; bkz. `postgres.ts`). Eski veride çakışan hesaplar varsa olduğu gibi kalır.
- `DATA_KEY` sunucudadır: sunucu ele geçirilirse kimlik verisi de açılabilir. Anahtar döndürme ve saklama süresi sonunda otomatik silme yok.
- Veritabanı yazımı başarısız olursa istek hata döner, değişiklik bellekte kalır ve sonraki kayıtta yeniden denenir.
- Mobil paketlerde `npm audit` 3 orta dereceli uyarı veriyor (`minimatch`, derleme aracı bağımlılığı); düzeltmesi kırıcı sürüm değişikliği istiyor. Sunucu ve web paketlerinde uyarı yok.
- Docker kurulumu, gerçek PostgreSQL sunucusu, SMTP, Expo bildirimi ve kendi OSRM sunucunuz gerçek ortamda denenmedi (yol üzerinde eşleştirme geliştirmede herkese açık deneme sunucusuyla bir kez denendi). Veritabanı katmanı gömülü PostgreSQL + PostGIS (PGlite) ile test edildi.

- Taşıma ücreti yalnızca test bakiyesinde hareket eder; gerçek para için ödeme kuruluşu, emanet (bloke) kuralları ve mutabakat ayrıca ele alınmalı.
- Son dakika iptali kuralı, sürücü paketi görüp şüpheyle reddettiğinde veya gönderici alıma gelmediğinde de güven puanını düşürür; yöneticinin bu kaydı kaldıracağı bir işlem yok. Sürücü güvenliğiyle çelişebilir.
- Askıya alınan veya kimliği reddedilen tarafın teslim alınmış paketi varsa teklif ve bloke açık kalır; yönetici elle çözmelidir.
- Konum tarayıcıdan gelir ve sahte olabilir; yalnızca sayfa açıkken gönderilir. Takip bağlantısını alan herkes süresi boyunca kullanabilir.
- Kanıt fotoğraflarında kişisel veri olabilir; meta veri silinir ama saklama süresi ve otomatik silme yok, hesap silinince de kalır.
- Riskli ürün uyarısı sözcük listesine dayanır; kolayca atlatılır ve yanlış uyarı verebilir. Denetim sayılmaz.
- Puanlar karşılıklı anlaşmayla veya birden fazla hesapla şişirilebilir; gizlenen yorumun puanı ortalamada kalır.
- Alarm eşleştirmesi ve ücret teklifi yol sağlayıcısına istek üretir; `/api/quote` için ayrı bir kullanıcı hız sınırı yok.
- Girişsiz öneriler pazarın özetini herkese açar: hangi il / ilçeler arasında, hangi gün, hangi boyutta açık ilan olduğu toplu olarak taranabilir. IP sınırı çok adresli taramayı engellemez. Küçük yerleşimde il / ilçe ve gün bilgisi kişiyi tahmin ettirebilir. Taşıma ücreti yol mesafesinden hesaplandığı için yaklaşık mesafeyi de ima eder.
- Onaylı sürücü, "uygun gönderiler" listesinde açık gönderilerin açıklama metnini, gönderici adını ve güven bilgisini görür (açıklamaya yazılan adres veya telefon da görünür). Listedeki sapma ve tahmini alım zamanı tam noktadan hesaplanır; çok sayıda yolculuk açan biri noktayı tahmin etmeye çalışabilir.
- "Yol üzerinde" kararı noktanın yol çizgisine kuş uçuşu uzaklığına dayanır; çıkışı olmayan otoyol, köprü, dağ veya boğaz yüzünden gerçek sapma belirgin biçimde büyük olabilir. Sürücü kabul etmeden önce kendisi değerlendirmelidir.
- Herkese açık OSRM deneme sunucusu yalnızca geliştirmededir; il / ilçe merkezleri ve geliştirmedeki ilan noktaları bu dış sunucuya gider. Yayında kendi `OSRM_URL` sunucunuz gerekir.

## Yayın öncesi yapılacaklar

- [ ] Çalışan sunucuda WSTG testi (TLS, başlıklar, hız sınırı, dosya yükleme, yetki)
- [ ] Yedekten geri yükleme denemesi
- [ ] Gerçek telefonda Android ve iOS denemesi
