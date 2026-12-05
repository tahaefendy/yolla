/**
 * E-posta ve telefon kuralları. İzinli e-posta alanları yalnızca burada tanımlıdır.
 * Sunucu zorunlu kılar; web aynı işlevlerle önceden uyarır. Kurallar yalnızca yeni yazılan
 * değerlere uygulanır: eski kayıtlar giriş ve parola sıfırlamada olduğu gibi çalışır.
 */
export const EMAIL_DOMAINS = ['gmail.com', 'hotmail.com', 'hotmail.com.tr', 'outlook.com', 'outlook.com.tr', 'icloud.com'] as const;

const isAllowed = (domain: string) => (EMAIL_DOMAINS as readonly string[]).includes(domain);

/** Yeni bir adres için sorun metni; sorun yoksa boş. */
export function emailProblem(value: string): string {
  const parts = value.trim().toLowerCase().split('@');
  const [local = '', domain = ''] = parts;
  if (parts.length !== 2 || !local || !domain || /\s/.test(local + domain)) return 'Geçerli bir e-posta yazın.';
  if (local.includes('+')) return '“+” içeren takma adresler kabul edilmez. Adresinizi “+” bölümü olmadan yazın.';
  if (!isAllowed(domain)) return 'Bu e-posta adresi kabul edilmiyor. Başka bir adres deneyin.';
  if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(local) || value.trim().length > 254) return 'Geçerli bir e-posta yazın.';
  return '';
}

/**
 * Aynı posta kutusunu gösteren yazımlar için ortak anahtar (yalnızca tekrar hesap denetiminde;
 * adres yazıldığı gibi saklanır). Bilinen sağlayıcılarda "+" eki, Gmail'de ayrıca noktalar
 * ve googlemail.com yazımı yok sayılır.
 */
export function emailKey(address: string): string {
  const s = address.trim().toLowerCase();
  const at = s.lastIndexOf('@');
  let local = s.slice(0, at);
  let domain = s.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (at < 1 || !isAllowed(domain)) return s;
  local = local.split('+')[0]!;
  if (domain === 'gmail.com') local = local.replaceAll('.', '');
  return `${local}@${domain}`;
}

export const PHONE_PROBLEM = 'Geçerli bir cep telefonu yazın.';

/**
 * Telefon alanına yazılanı düzenler: yalnızca rakam; "05…" (en çok 11 hane) veya "5…" (en çok 10).
 * +90 / 0090 / 90 ile yapıştırılan numara "05…" biçimine çevrilir. Kurala uymayan değişiklik
 * geri çevrilir ve önceki değer döner.
 */
export function typePhone(raw: string, previous = ''): string {
  let digits = raw.replace(/\D/g, '');
  const prefix = digits.startsWith('0090') ? 4 : digits.startsWith('90') && (raw.includes('+') || digits.length >= 12) ? 2 : 0;
  if (prefix) digits = `0${digits.slice(prefix).replace(/^0/, '')}`;
  return /^(0(5\d{0,9})?|5\d{0,9})?$/.test(digits) ? digits : previous;
}

/** Türkiye cep numarasını saklama biçimine (05XXXXXXXXX) çevirir; geçersizse null. */
export function normalizePhone(value: string): string | null {
  const s = value.trim();
  if (!/^\+?[\d ()-]+$/.test(s) || (s.startsWith('+') && !s.replace(/\D/g, '').startsWith('90'))) return null;
  const typed = typePhone(s);
  if (/^05\d{9}$/.test(typed)) return typed;
  return /^5\d{9}$/.test(typed) ? `0${typed}` : null;
}
