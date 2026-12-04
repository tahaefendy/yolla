# Yolla

## İş dağıtımı

| İş | Kim yapar |
| --- | --- |
| Kolay: kod arama, log özetleme, dokümantasyon, basit ve tekrarlı düzenleme | `gemini-isci` |
| Orta | Ana model |
| Zor: mimari, zor hata ayıklama | `uzman` |
| Güvenlik, ödeme, kimlik doğrulama (küçük görünse de) | `uzman` |

- `gemini-isci` dosya değiştirdikten sonra `kontrolcu` çalışır. Sonuç `SORUN VAR` ise sorunlar giderilmeden iş bitmiş sayılmaz.
- `.env`, API anahtarı, kimlik bilgisi ve müşteri verisi (`data/`, `backups/`) Gemini'ye gönderilmez; görev metnine de yazılmaz.
- `agy` çalıştığı klasördeki dosyaları okuyabilir; `.gitignore` bunu engellemez.
