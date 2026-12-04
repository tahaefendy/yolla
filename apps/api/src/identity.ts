/**
 * Kimlik bilgileri ve belgeler. Kimlik numarası, seri no, doğum tarihi, ehliyet
 * bilgileri ve tüm belge fotoğrafları AES-256-GCM ile şifreli saklanır.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { Blobs } from './blobs.ts';
import { sanitizeImage } from './images.ts';
import type { Identity, Role } from './store.ts';
import { HttpError, str } from './validate.ts';

export const SELFIE_POSES = ['center', 'up', 'down', 'right', 'left'] as const;
export const PHOTO_KINDS = [
  'licenseFront',
  'licenseBack',
  ...SELFIE_POSES.map((p) => `selfie-${p}` as const),
] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

export const LICENSE_CLASSES = ['A1', 'A2', 'A', 'B1', 'B', 'BE', 'C1', 'C1E', 'C', 'CE', 'D1', 'D1E', 'D', 'DE'];
const MAX_PHOTO = 1024 * 1024;

export interface Person {
  nationalId: string;
  serialNo: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  license?: { number: string; class: string; issuedAt: string; expiresAt: string };
}

/**
 * Nüfus kaydı sorgusu. NVİ'nin herkese açık doğrulama servisi kapalıdır; KPS
 * erişimi kurumsal başvuru ister. Erişim alınınca bu arayüz uygulanır.
 * O zamana kadar her başvuru yöneticinin elle incelemesine düşer.
 */
export interface Registry {
  check(person: Person): Promise<'match' | 'mismatch' | 'unavailable'>;
}
export const noRegistry: Registry = { check: async () => 'unavailable' };

export function vault(key: Buffer) {
  if (key.length !== 32) throw new Error('Veri anahtarı 32 bayt olmalı');
  const seal = (plain: Buffer) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  };
  const open = (sealed: Buffer) => {
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
  };
  return {
    seal,
    open,
    sealPerson: (p: Person) => seal(Buffer.from(JSON.stringify(p))).toString('base64'),
    openPerson: (s: string) => JSON.parse(open(Buffer.from(s, 'base64')).toString('utf8')) as Person,
    /** Aynı kimlik numarasını, numarayı açmadan karşılaştırmak için. */
    fingerprint: (nationalId: string) => createHmac('sha256', key).update(nationalId).digest('hex'),
  };
}
export type Vault = ReturnType<typeof vault>;

/** T.C. kimlik numarasının denetim basamakları. Numaranın gerçek olduğunu kanıtlamaz. */
export function validNationalId(id: string) {
  if (!/^[1-9]\d{10}$/.test(id)) return false;
  const d = [...id].map(Number);
  const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const even = d[1]! + d[3]! + d[5]! + d[7]!;
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  const eleventh = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return d[9] === tenth && d[10] === eleventh;
}

const bad = (message: string) => new HttpError(400, message);

function day(v: unknown, field: string) {
  const text = str(v, field, 10, 10);
  const time = Date.parse(`${text}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text) {
    throw bad(`Geçersiz alan: ${field}`);
  }
  return text;
}

const today = () => new Date().toISOString().slice(0, 10);
const yearsAgo = (n: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - n);
  return d.toISOString().slice(0, 10);
};

const object = (v: unknown, field: string) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw bad(`Eksik bilgi: ${field}`);
  return v as Record<string, unknown>;
};

function photo(v: unknown, label: string) {
  if (typeof v !== 'string' || !v) throw bad(`Eksik fotoğraf: ${label}`);
  if (v.length > Math.ceil(MAX_PHOTO / 3) * 4) throw new HttpError(413, `${label} fotoğrafı 1 MB sınırını aşıyor`);
  const image = sanitizeImage(Buffer.from(v, 'base64'));
  if (!image) throw new HttpError(415, `${label}: yalnızca geçerli JPEG veya PNG yüklenebilir`);
  return image.bytes;
}

const POSE_LABEL = { center: 'Selfie (karşı)', up: 'Selfie (yukarı)', down: 'Selfie (aşağı)', right: 'Selfie (sağ)', left: 'Selfie (sol)' };

/** Başvurunun tamamını doğrular; hiçbir şey yazmaz. */
export function parseIdentity(raw: unknown, roles: Role[]) {
  const input = object(raw, 'kimlik bilgileri');
  const nationalId = str(input.nationalId, 'nationalId', 11, 11);
  if (!validNationalId(nationalId)) throw bad('T.C. kimlik numarası geçersiz');
  const serialNo = str(input.serialNo, 'serialNo', 9, 9).toUpperCase();
  if (!/^[A-Z]\d{2}[A-Z]\d{5}$/.test(serialNo)) throw bad('Kimlik seri numarası geçersiz (örnek biçim: A12B34567)');
  const person: Person = {
    nationalId,
    serialNo,
    firstName: str(input.firstName, 'firstName', 50),
    lastName: str(input.lastName, 'lastName', 50),
    birthDate: day(input.birthDate, 'birthDate'),
  };
  if (person.birthDate > yearsAgo(18)) throw bad('Kayıt için 18 yaşını doldurmuş olmalısınız');
  if (person.birthDate < yearsAgo(100)) throw bad('Geçersiz alan: birthDate');
  if (input.consent !== true) throw bad('Kimlik bilgilerinin işlenmesi için onay gerekli');

  const photos = new Map<PhotoKind, Buffer>();
  if (roles.includes('driver')) {
    const l = object(input.license, 'sürücü belgesi');
    const number = str(l.number, 'license.number', 12, 5).toUpperCase();
    if (!/^[A-Z0-9]+$/.test(number)) throw bad('Sürücü belgesi numarası geçersiz');
    const category = str(l.class, 'license.class', 3);
    if (!LICENSE_CLASSES.includes(category)) throw bad('Sürücü belgesi sınıfı geçersiz');
    const issuedAt = day(l.issuedAt, 'license.issuedAt');
    const expiresAt = day(l.expiresAt, 'license.expiresAt');
    if (issuedAt > today() || issuedAt <= person.birthDate) throw bad('Sürücü belgesi veriliş tarihi geçersiz');
    if (expiresAt <= today()) throw bad('Sürücü belgesinin süresi dolmuş');
    person.license = { number, class: category, issuedAt, expiresAt };
    photos.set('licenseFront', photo(l.front, 'Sürücü belgesi ön yüz'));
    photos.set('licenseBack', photo(l.back, 'Sürücü belgesi arka yüz'));
    const selfie = object(input.selfie, 'selfie');
    for (const pose of SELFIE_POSES) photos.set(`selfie-${pose}`, photo(selfie[pose], POSE_LABEL[pose]));
    if (input.biometricConsent !== true) throw bad('Selfie görüntülerinin işlenmesi için ayrıca onay gerekli');
  }
  return { person, photos };
}

export async function storeIdentity(
  parsed: ReturnType<typeof parseIdentity>,
  deps: { vault: Vault; blobs: Blobs; registry: Registry },
): Promise<Identity> {
  const ids: Record<string, string> = {};
  for (const [kind, bytes] of parsed.photos) {
    const id = randomUUID();
    await deps.blobs.put(id, deps.vault.seal(bytes));
    ids[kind] = id;
  }
  const { person } = parsed;
  const registry = await deps.registry.check(person).catch(() => 'unavailable' as const);
  const now = new Date().toISOString();
  return {
    sealed: deps.vault.sealPerson(person),
    fingerprint: deps.vault.fingerprint(person.nationalId),
    photos: ids,
    ...(person.license ? { licenseExpiresAt: person.license.expiresAt } : {}),
    registry,
    status: 'pending',
    submittedAt: now,
    consentAt: now,
  };
}

export const removePhotos = (identity: Identity | undefined, blobs: Blobs) =>
  Promise.all(Object.values(identity?.photos ?? {}).map((id) => blobs.remove(id)));
