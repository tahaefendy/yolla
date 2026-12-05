# Yolla

## İş dağıtımı

| İş | Kim yapar |
| --- | --- |
| Kolay: araştırma (uzun sürebilir), kod arama, log özetleme, dokümantasyon, basit ve tekrarlı düzenleme | `gemini-isci` |
| Orta; metin, düzen ve küçük arayüz değişiklikleri (kayıt/ödeme ekranında olsa da) | Ana model |
| Zor: mimari, zor hata ayıklama | `uzman` |
| Güvenlik, ödeme, kimlik doğrulama mantığı veya sunucu kuralı değişikliği | `uzman` |

## Token tasarrufu

- En az efor ve token harcanır. Projeyi baştan okuma; yalnızca işin gerektirdiği dosyalar aranıp ilgili bölümleri okunur.
- Alt ajana verilen görevde bilinen dosya yolları ve bağlam yazılır; ajan projeyi baştan taramaz.
- Tarayıcı denemesi (ekran görüntüsü, geçici sunucu) yalnızca kullanıcı isteyince yapılır; normalde `npm run typecheck` ve `npm test` yeterlidir (web değiştiyse web tip denetimi).
- Alt ajanın çalıştırıp geçtiğini bildirdiği testler ikinci kez çalıştırılmaz.
- Raporlar kısa tutulur; dosya listeleri ve uzun dökümler istenmez.

- Opus modeli hiçbir zaman kullanılmaz. Claude tarafında ana model ve alt ajanlar Sonnet 5.5 (effort: medium), Gemini tarafında `gemini-4-hydrogen-medium` kullanılır. `model` verilmeden başlatılan ajanlar için de `model: sonnet` yazılır.
- `gemini-isci` dosya değiştirdikten sonra `kontrolcu` çalışır. Sonuç `SORUN VAR` ise sorunlar giderilmeden iş bitmiş sayılmaz.
- `.env`, API anahtarı, kimlik bilgisi ve müşteri verisi (`data/`, `backups/`) Gemini'ye gönderilmez; görev metnine de yazılmaz.
- `agy` çalıştığı klasördeki dosyaları okuyabilir; `.gitignore` bunu engellemez.
