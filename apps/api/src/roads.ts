/**
 * Yol çizgileri: önbellekli, sıraya alınmış ve hız sınırlı. Eşleştirme, öneriler ve
 * haritadaki çizim aynı önbelleği kullanır; aynı iki nokta yol sunucusuna bir kez
 * sorulur. Yanıtlar bellektedir, API yeniden başlayınca yeniden alınır.
 */
import { haversineKm, type Point, type RoadPath, type RoadProvider } from '@yolla/core';

/** high: kayıtlı ilan işlemleri · low: girişsiz sorgular ve harita çizimi */
export type Priority = 'high' | 'low';

const MAX_CACHED = 2_000;
const MAX_QUEUED: Record<Priority, number> = { high: 200, low: 40 };
/** Art arda bu kadar hatadan sonra yol sunucusuna bir süre soru gönderilmez. */
const MAX_FAILURES = 5;
const PAUSE_MS = 30_000;

export interface Roads {
  available: boolean;
  cached(from: Point, to: Point): boolean;
  segment(from: Point, to: Point, priority?: Priority): Promise<RoadPath>;
  /** `segment` gibi, ama en çok `waitMs` bekler; süre dolarsa undefined ve istek arka planda sürer. */
  segmentWithin(from: Point, to: Point, waitMs: number, priority?: Priority): Promise<RoadPath | undefined>;
  /**
   * Güzergâhın yol çizgisi (ardışık her nokta çifti için bir parça). Yol sunucusu
   * yoksa, hata verirse veya süre dolarsa undefined; istek arka planda sürer.
   */
  path(points: Point[], options?: { waitMs?: number; priority?: Priority }): Promise<RoadPath[] | undefined>;
}

const keyOf = (from: Point, to: Point) => [from.lat, from.lon, to.lat, to.lon].map((n) => n.toFixed(4)).join();

/** intervalMs > 0 ise istekler tek tek ve en az bu aralıkla gönderilir (paylaşılan deneme sunucusu). */
export function createRoads(provider: RoadProvider | undefined, intervalMs = 0): Roads {
  const done = new Map<string, RoadPath>();
  const pending = new Map<string, Promise<RoadPath>>();
  const queues: Record<Priority, (() => Promise<void>)[]> = { high: [], low: [] };
  const concurrency = intervalMs > 0 ? 1 : 4;
  let active = 0;
  let lastStart = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let pausedUntil = 0;

  function pump() {
    while (!timer && active < concurrency && (queues.high.length || queues.low.length)) {
      const wait = lastStart + intervalMs - Date.now();
      if (intervalMs > 0 && wait > 0) {
        timer = setTimeout(() => {
          timer = undefined;
          pump();
        }, wait);
        return;
      }
      const job = (queues.high.shift() ?? queues.low.shift())!;
      active++;
      lastStart = Date.now();
      void job().finally(() => {
        active--;
        pump();
      });
    }
  }

  function segment(from: Point, to: Point, priority: Priority = 'high'): Promise<RoadPath> {
    // Aynı nokta için yol sorulmaz.
    if (haversineKm(from, to) < 0.05) {
      return Promise.resolve({ distanceKm: 0, durationMin: 0, line: [[from.lat, from.lon], [to.lat, to.lon]] });
    }
    const key = keyOf(from, to);
    const hit = done.get(key);
    if (hit) {
      // Son kullanılan en sona: sınır dolunca en eski silinir.
      done.delete(key);
      done.set(key, hit);
      return Promise.resolve(hit);
    }
    const running = pending.get(key);
    if (running) return running;
    if (!provider) return Promise.reject(new Error('Yol sunucusu ayarlı değil'));
    if (Date.now() < pausedUntil) return Promise.reject(new Error('Yol sunucusu geçici olarak devre dışı'));
    if (queues[priority].length >= MAX_QUEUED[priority]) return Promise.reject(new Error('Yol sırası dolu'));
    const request = new Promise<RoadPath>((resolve, reject) => {
      queues[priority].push(async () => {
        try {
          const road = await provider(from, to);
          failures = 0;
          done.set(key, road);
          if (done.size > MAX_CACHED) done.delete(done.keys().next().value!);
          pending.delete(key);
          resolve(road);
        } catch (e) {
          // Başarısız yanıt saklanmaz.
          if (++failures >= MAX_FAILURES) {
            pausedUntil = Date.now() + PAUSE_MS;
            failures = 0;
          }
          pending.delete(key);
          reject(e);
        }
      });
    });
    pending.set(key, request);
    pump();
    return request;
  }

  /** Süre dolarsa undefined; geç gelen hata `work` üzerinde yakalanmış sayılır (race dinler). */
  async function within<T>(work: Promise<T>, waitMs: number): Promise<T | undefined> {
    let limit: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => {
      limit = setTimeout(resolve, waitMs, undefined);
    });
    try {
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(limit);
    }
  }

  const segmentWithin = (from: Point, to: Point, waitMs: number, priority: Priority = 'high') => within(segment(from, to, priority), waitMs);

  async function path(points: Point[], { waitMs = 10_000, priority = 'high' }: { waitMs?: number; priority?: Priority } = {}) {
    if (!provider) return undefined;
    const all = Promise.all(points.slice(1).map((to, i) => segment(points[i]!, to, priority))).catch((e) => {
      console.error('Yol çizgisi alınamadı', e instanceof Error ? e.message : e);
      return undefined;
    });
    return within(all, waitMs);
  }

  return { available: Boolean(provider), cached: (from, to) => done.has(keyOf(from, to)), segment, segmentWithin, path };
}
