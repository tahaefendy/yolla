import { emailProblem, normalizePhone, PHONE_PROBLEM, type Point } from '@yolla/core';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const bad = (field: string) => new HttpError(400, `Geçersiz alan: ${field}`);

export function str(v: unknown, field: string, max = 200, min = 1): string {
  if (typeof v !== 'string') throw bad(field);
  const s = v.trim();
  if (s.length < min || s.length > max) throw bad(field);
  return s;
}

export function email(v: unknown): string {
  const s = str(v, 'email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('email');
  return s;
}

/** Yeni yazılan adres (kayıt, e-posta değişikliği): izinli sağlayıcı, "+" yok. Giriş ve sıfırlama `email` kullanır. */
export function newEmail(v: unknown): string {
  const s = email(v);
  const problem = emailProblem(s);
  if (problem) throw new HttpError(400, problem);
  return s;
}

/** Türkiye cep numarası; tek biçimde (05XXXXXXXXX) saklanır. */
export function phoneNumber(v: unknown): string {
  const s = normalizePhone(str(v, 'phone', 25));
  if (!s) throw new HttpError(400, PHONE_PROBLEM);
  return s;
}

export function num(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw bad(field);
  return v;
}

export function date(v: unknown, field: string): string {
  const t = Date.parse(str(v, field, 40));
  if (Number.isNaN(t)) throw bad(field);
  return new Date(t).toISOString();
}

/** Türkiye sınırlarını kapsayan kaba kutu. */
export function point(v: unknown, field: string): Point {
  if (typeof v !== 'object' || v === null) throw bad(field);
  const o = v as Record<string, unknown>;
  return {
    lat: num(o.lat, `${field}.lat`, 35.5, 42.5),
    lon: num(o.lon, `${field}.lon`, 25.5, 45),
    ...(o.label === undefined ? {} : { label: str(o.label, `${field}.label`, 100) }),
  };
}
