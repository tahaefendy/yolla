'use client';

import createGlobe from '../lib/cobe/index.js';
import { useEffect, useRef } from 'react';

/** Haritadaki örnek bağlantılar için il merkezleri (enlem, boylam). */
const CITIES: Record<string, [number, number]> = {
  İstanbul: [41.01, 28.98],
  Ankara: [39.93, 32.86],
  İzmir: [38.42, 27.14],
  Antalya: [36.9, 30.7],
  Bursa: [40.19, 29.06],
  Konya: [37.87, 32.48],
  Adana: [37.0, 35.32],
  Gaziantep: [37.07, 37.38],
  Diyarbakır: [37.91, 40.24],
  Erzurum: [39.9, 41.27],
  Trabzon: [41.0, 39.72],
  Samsun: [41.29, 36.33],
  Van: [38.5, 43.38],
  Eskişehir: [39.78, 30.52],
  Kayseri: [38.72, 35.48],
};

const LINKS: [string, string][] = [
  ['İstanbul', 'Ankara'],
  ['İzmir', 'Konya'],
  ['Ankara', 'Erzurum'],
  ['Bursa', 'Antalya'],
  ['Samsun', 'Kayseri'],
  ['Adana', 'Gaziantep'],
  ['Trabzon', 'Erzurum'],
  ['Diyarbakır', 'Van'],
  ['Eskişehir', 'İzmir'],
  ['İstanbul', 'Trabzon'],
];

/** Türkiye'yi ekranın ortasına getiren dönüş açıları (cobe'nin kendi formülü). */
const LNG = 35;
const LAT = 39;
const BASE_PHI = Math.PI - ((LNG * Math.PI) / 180 - Math.PI / 2);
const BASE_THETA = (LAT * Math.PI) / 180 - 0.1;

/**
 * Aceternity tarzı dönen dünya: Türkiye ortada, iller arasında yanıp sönen yaylar.
 * WebGL yoksa veya hareket azaltma açıksa sabit durur; ekrandan çıkınca çizim durur.
 */
export default function Globe() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = el.offsetWidth;
    let visible = true;
    let frame = 0;
    let t = 0;

    const arcs = (time: number) =>
      LINKS.map(([a, b], i) => {
        // Her yay kendi sırasıyla çizilir, kısa süre kalır, sonra silinir.
        const p = ((time * 0.18 + i / LINKS.length) % 1) * 1.6;
        const progress: [number, number] = [Math.max(0, Math.min(1, p - 0.6)), Math.min(1, p)];
        return { from: CITIES[a]!, to: CITIES[b]!, progress: still ? 1 : progress };
      });

    let globe: ReturnType<typeof createGlobe>;
    try {
      globe = createGlobe(el, {
        devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        width: width * 2,
        height: width * 2,
        phi: BASE_PHI,
        theta: BASE_THETA,
        dark: 0,
        diffuse: 1.25,
        scale: 1.3,
        mapSamples: 20000,
        mapBrightness: 5,
        mapBaseBrightness: 0.02,
        baseColor: [1, 1, 1],
        markerColor: [0.09, 0.5, 0.24],
        glowColor: [0.92, 0.97, 0.93],
        arcColor: [0.09, 0.5, 0.24],
        arcWidth: 0.9,
        arcHeight: 0.3,
        markerElevation: 0.01,
        opacity: 0.95,
        markers: Object.values(CITIES).map((location) => ({ location, size: 0.014 })),
        arcs: arcs(0),
      });
    } catch {
      // WebGL desteklenmiyor: kutu boş kalır, yanındaki yazı yeterli.
      return;
    }

    const resize = () => {
      width = el.offsetWidth;
      globe.update({ width: width * 2, height: width * 2 });
    };
    const io = new IntersectionObserver(([e]) => {
      visible = Boolean(e?.isIntersecting);
      if (visible && !still) loop();
    });
    io.observe(el);
    window.addEventListener('resize', resize);

    let last = performance.now();
    function loop() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame((now) => {
        if (!visible) return;
        t += Math.min(now - last, 50) / 1000;
        last = now;
        // Türkiye görünür kalsın diye dünya tam dönmez, hafifçe sallanır.
        globe.update({ phi: BASE_PHI + Math.sin(t * 0.3) * 0.12, arcs: arcs(t) });
        loop();
      });
    }
    if (!still) loop();
    requestAnimationFrame(() => el.classList.add('ready'));

    return () => {
      cancelAnimationFrame(frame);
      io.disconnect();
      window.removeEventListener('resize', resize);
      globe.destroy();
    };
  }, []);

  return <canvas ref={canvas} className="globe" aria-hidden="true" />;
}
