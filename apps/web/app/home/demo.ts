import { useEffect, useState } from 'react';
import { DELIVERY, SIZES, SLOTS, dateText, localDate } from '../lib/draft';
import { PROVINCES, pointFor } from '../lib/places';
import { roadText, type Road } from '../lib/road';

/** Ana sayfadaki örnek akış. Hiçbir veri sunucuya gönderilmez veya kaydedilmez. */

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
const between = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const ITEMS = ['Kitap kolisi', 'Hediye paketi', 'Yedek parça', 'El yapımı seramik', 'Kışlık kıyafet'];

function scenario() {
  const from = pick(PROVINCES);
  let to = pick(PROVINCES);
  // Haritada görülebilsin diye iki il birbirinden uzak seçilir.
  while (Math.hypot(to.lat - from.lat, to.lon - from.lon) < 3.5) to = pick(PROVINCES);
  const fromDistrict = pick(from.districts)[0];
  const toDistrict = pick(to.districts)[0];
  const parts = { detour: between(30, 39), time: between(18, 24), overlap: between(14, 19), capacity: between(9, 14) };
  return {
    from: { province: from.label, point: pointFor(from.label, fromDistrict)! },
    to: { province: to.label, point: pointFor(to.label, toDistrict)! },
    fromDistrict,
    toDistrict,
    date: dateText(localDate(1)),
    slot: pick(Object.values(SLOTS)),
    // Örnek eşyalar koliye sığar; zarf seçilmez.
    size: pick([SIZES.small, SIZES.medium, SIZES.large]),
    deliver: DELIVERY[between(1, 3)]!,
    item: pick(ITEMS),
    detourKm: between(3, 14),
    parts,
    score: parts.detour + parts.time + parts.overlap + parts.capacity,
    code: String(between(100000, 999999)),
  };
}

export type Scenario = ReturnType<typeof scenario>;

export interface Row {
  label: string;
  value: string;
}

interface Phase {
  title: string;
  ms: number;
  rows: (s: Scenario, road?: Road) => Row[];
  button?: string;
  status?: string;
  note?: string;
}

const LATER = 'Bu aşama gerçek taşıma açıldığında yapılır; şu an gönderi taşınmıyor.';

export const PHASES: Phase[] = [
  { title: 'Nereden: il seçimi', ms: 2200, rows: (s) => [{ label: 'Nereden', value: s.from.province }] },
  {
    title: 'Nereye: il seçimi',
    ms: 2200,
    rows: (s) => [
      { label: 'Nereden', value: s.from.province },
      { label: 'Nereye', value: s.to.province },
    ],
  },
  {
    title: 'İlçeleri seçme',
    ms: 3000,
    button: 'Devam et',
    rows: (s, road) => [
      { label: 'Alım ilçesi', value: s.fromDistrict },
      { label: 'Teslim ilçesi', value: s.toDistrict },
      { label: 'Güzergâh', value: roadText(road) },
    ],
  },
  {
    title: 'Teslim günü ve saati',
    ms: 3000,
    rows: (s) => [
      { label: 'Teslim edeceğiniz gün', value: s.date },
      { label: 'Saat aralığı', value: `${s.slot.label} (${s.slot.start}–${s.slot.end})` },
    ],
  },
  {
    title: 'Gönderi bilgileri',
    ms: 4000,
    button: 'Özeti gör',
    rows: (s) => [
      { label: 'Boyut', value: `${s.size.label} (${s.size.example})` },
      { label: 'En geç teslim', value: s.deliver },
      { label: 'Ne gönderiyorsunuz?', value: s.item },
    ],
  },
  {
    title: 'Özet',
    ms: 3200,
    button: 'Kayıt ol ve devam et',
    rows: (s) => [
      { label: 'Güzergâh', value: `${s.from.point.label} → ${s.to.point.label}` },
      { label: 'Gönderi', value: `${s.size.label} · ${s.item}` },
    ],
  },
  {
    title: 'Hesap ve kimlik onayı',
    ms: 3800,
    button: 'Onaya gönder',
    status: 'Yönetici onayladı',
    rows: () => [
      { label: 'Ad soyad', value: 'Örnek Gönderici' },
      { label: 'T.C. kimlik ve seri no', value: '••••••••••• · •••••••••' },
      { label: 'E-posta', value: 'doğrulandı' },
    ],
  },
  {
    title: 'Gönderiyi kaydetme',
    ms: 3500,
    button: 'Gönderiyi kaydet',
    status: 'Sürücü aranıyor',
    rows: (s) => [
      { label: 'Ağırlık ve hacim', value: `${s.size.kg} kg · ${s.size.liters} L` },
      { label: 'Fotoğraf', value: 'eklendi (isteğe bağlı)' },
      { label: 'Beyan', value: '☑ Yasaklı veya tehlikeli madde yok' },
    ],
  },
  {
    title: 'Uygun sürücüleri bulma',
    ms: 4000,
    button: 'Teklif gönder',
    rows: (s) => [
      { label: 'Sürücü', value: 'Örnek Sürücü' },
      { label: 'Uyum puanı', value: `${s.score}/100 · sapma ${s.detourKm} km` },
      { label: 'Puan dağılımı', value: `sapma ${s.parts.detour}/40 · zaman ${s.parts.time}/25 · yol ${s.parts.overlap}/20 · kapasite ${s.parts.capacity}/15` },
    ],
  },
  {
    title: 'Teklif sürücüde',
    ms: 2800,
    status: 'Sürücü yanıtı bekleniyor',
    rows: (s) => [{ label: 'Teklif', value: `${s.item}, ${s.from.point.label} → ${s.to.point.label}` }],
  },
  {
    title: 'Sürücü kabul etti',
    ms: 3000,
    button: 'Kabul et',
    status: 'Eşleşti',
    rows: () => [{ label: 'Bildirim', value: 'Teklifiniz kabul edildi' }],
  },
  {
    title: 'Paketi teslim alma',
    ms: 3500,
    status: 'Sürücü paketi gördü',
    note: LATER,
    rows: (s) => [
      { label: 'Alım noktası', value: s.from.point.label },
      { label: 'Kontrol', value: 'Sürücü paketi görür; uygun değilse reddedebilir' },
    ],
  },
  {
    title: 'Yolda',
    ms: 7000,
    status: 'Yolculuk sürüyor',
    note: `${LATER} Canlı konum takibi henüz yok.`,
    rows: (s, road) => [
      { label: 'Güzergâh', value: `${s.from.point.label} → ${s.to.point.label}` },
      { label: 'Tahmin', value: roadText(road) },
    ],
  },
  {
    title: 'Teslim ve onay',
    ms: 5000,
    button: 'Teslimi onayla',
    status: 'Teslim edildi',
    note: LATER,
    rows: (s) => [
      { label: 'Teslim noktası', value: s.to.point.label },
      { label: 'Alıcının verdiği kod', value: s.code },
    ],
  },
];

const ROAD = PHASES.findIndex((p) => p.title === 'Yolda');
const TICK = 50;

export function useDemo(active: boolean) {
  const [state, setState] = useState<{ s: Scenario; phase: number; elapsed: number } | null>(null);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!active) return setState(null);
    // Hareket azaltma tercihinde animasyon kendiliğinden başlamaz.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
    setState({ s: scenario(), phase: 0, elapsed: 0 });
  }, [active]);

  const advance = (v: NonNullable<typeof state>) =>
    v.phase + 1 < PHASES.length ? { ...v, phase: v.phase + 1, elapsed: 0 } : { s: scenario(), phase: 0, elapsed: 0 };

  useEffect(() => {
    if (!active || !playing) return;
    const timer = setInterval(() => {
      setState((v) => (!v ? v : v.elapsed + TICK < PHASES[v.phase]!.ms ? { ...v, elapsed: v.elapsed + TICK } : advance(v)));
    }, TICK);
    return () => clearInterval(timer);
  }, [active, playing]);

  if (!active || !state) return null;
  const { s, phase, elapsed } = state;
  const progress = Math.min(1, elapsed / PHASES[phase]!.ms);
  return {
    scenario: s,
    phase,
    progress,
    playing,
    toggle: () => setPlaying((p) => !p),
    next: () => setState((v) => v && advance(v)),
    // Haritada görünenler aşamaya göre açılır.
    from: phase >= 2 ? s.from : { province: s.from.province, point: pointFor(s.from.province)! },
    to: phase === 0 ? undefined : phase >= 2 ? s.to : { province: s.to.province, point: pointFor(s.to.province)! },
    vehicle: phase < ROAD - 1 ? null : phase === ROAD - 1 ? 0 : phase === ROAD ? progress : 1,
  };
}

export type Demo = NonNullable<ReturnType<typeof useDemo>>;
