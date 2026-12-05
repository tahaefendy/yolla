import { SIZE_CLASSES, type SizeId } from '../../../../packages/core/src/pricing.ts';
import { haversineKm } from '../../../../packages/core/src/routing.ts';
import type { Point } from './api';
import { districtsOf, province } from './places';

/** Ana sayfada girilen bilgiler. Kayıt/girişten sonra panel formunu doldurur. */
export interface Draft {
  role: 'sender' | 'driver' | '';
  from: string;
  /** Boş: il merkezi */
  fromDistrict: string;
  to: string;
  toDistrict: string;
  date: string;
  slot: keyof typeof SLOTS | '';
  /** -1: seçilmedi */
  deliverDays: number;
  size: keyof typeof SIZES | '';
  description: string;
  time: string;
  space: keyof typeof SPACES | '';
  /** 0: seçilmedi */
  detourKm: number;
  /** Kullanıcı özet adımına ulaştı; panel formu doldurulabilir. */
  ready: boolean;
}

/** Paketin sürücüye verilebileceği saat aralıkları. Gece, gün değişmeden biter. */
export const SLOTS = {
  morning: { label: 'Sabah', start: '06:00', end: '12:00' },
  noon: { label: 'Öğle', start: '12:00', end: '18:00' },
  evening: { label: 'Akşam', start: '18:00', end: '21:00' },
  night: { label: 'Gece', start: '21:00', end: '23:59' },
} as const;

/** Boyut sınıfları ücret hesabıyla aynı kaynaktan gelir. En büyük sınıfta formu dolduran örnek değer kullanılır. */
export const SIZES = Object.fromEntries(
  SIZE_CLASSES.map((c) => [
    c.id,
    { label: c.label, example: c.example, hint: c.hint, kg: c.id === 'xlarge' ? 40 : c.maxKg, liters: c.id === 'xlarge' ? 200 : c.maxLiters },
  ]),
) as Record<SizeId, { label: string; example: string; hint: string; kg: number; liters: number }>;

export const SPACES = {
  small: { label: 'Küçük yer', hint: '10 kg · 50 L', kg: 10, liters: 50 },
  half: { label: 'Yarım bagaj', hint: '30 kg · 150 L', kg: 30, liters: 150 },
  full: { label: 'Tam bagaj', hint: '60 kg · 350 L', kg: 60, liters: 350 },
} as const;

export const DELIVERY = ['Aynı gün', 'Ertesi gün', '2 gün içinde', '3 gün içinde'] as const;

const KEY = 'yolla.draft.v2';
const pad = (n: number) => String(n).padStart(2, '0');

/** Tarayıcının yerel tarihi, YYYY-AA-GG. */
export function localDate(addDays = 0, base = new Date()) {
  const d = new Date(base);
  d.setDate(d.getDate() + addDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const dateText = (date: string) =>
  new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' }).format(new Date(`${date}T12:00`));

export const emptyDraft = (): Draft => ({
  role: '',
  from: '',
  fromDistrict: '',
  to: '',
  toDistrict: '',
  date: '',
  slot: '',
  deliverDays: -1,
  size: '',
  description: '',
  time: '',
  space: '',
  detourKm: 0,
  ready: false,
});

export function readDraft(): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Draft | null;
    if (!d) return null;
    // Günü geçmiş taslakta yalnızca tarih ve hazır işareti silinir.
    const stale = d.date !== '' && d.date < localDate();
    const draft: Draft = { ...emptyDraft(), ...d, ...(stale ? { date: '', ready: false } : {}) };
    // Kaldırılan saat seçeneği (eski "Gün boyu") yeniden sorulur.
    if (draft.slot && !Object.hasOwn(SLOTS, draft.slot)) Object.assign(draft, { slot: '', ready: false });
    // Listede olmayan eski il veya ilçe adı silinir.
    for (const side of ['from', 'to'] as const) {
      if (draft[side] && !province(draft[side])) Object.assign(draft, { [side]: '', ready: false });
      if (!districtsOf(draft[side]).includes(draft[`${side}District`])) draft[`${side}District`] = '';
    }
    return draft;
  } catch {
    return null;
  }
}

/** Güzergâhı girilmiş taslak. Ana sayfada yarım bırakılan seçimler boş kalır, girilenler korunur. */
export function startedDraft(role: 'sender' | 'driver') {
  const d = readDraft();
  return d && d.role === role && d.from && d.to ? d : null;
}

export const writeDraft = (d: Draft) => sessionStorage.setItem(KEY, JSON.stringify(d));
export const clearDraft = () => sessionStorage.removeItem(KEY);

/** Seçilen noktalar arasında kuş uçuşu mesafeden kaba tahmin; gerçek yol mesafesi değildir. */
export function estimate(from?: Point, to?: Point) {
  const km = from && to ? haversineKm(from, to) * 1.25 : 0;
  return { km: Math.round(km / 10) * 10, hours: Math.max(1, Math.round(km / 70)) };
}
