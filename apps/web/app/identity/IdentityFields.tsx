'use client';

import { useState } from 'react';
import { shrink } from '../lib/photo';
import { ErrorText, useAction } from '../lib/ui';
import SelfieCapture, { POSES, type Selfie } from './SelfieCapture';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const CLASSES = ['A1', 'A2', 'A', 'B1', 'B', 'BE', 'C1', 'C1E', 'C', 'CE', 'D1', 'D1E', 'D', 'DE'];

const empty = {
  firstName: '',
  lastName: '',
  nationalId: '',
  serialNo: '',
  birthDate: '',
  licenseNumber: '',
  licenseClass: '',
  issuedAt: '',
  expiresAt: '',
  front: '',
  back: '',
  selfie: {} as Selfie,
};

const PARTS = ['identity', 'license', 'selfie'] as const;
export type Part = (typeof PARTS)[number];

/** Gönderimden önce alınacak onaylar. `payload` yalnızca hepsi kabul edildikten sonra gönderilir. */
export const identityConsents = (driver: boolean) => [
  { title: 'Kimlik bilgilerinin işlenmesi', text: 'Kimlik bilgilerimin doğrulama ve olası yasal bildirim için işlenmesini kabul ediyorum (taslak metin).' },
  ...(driver
    ? [{ title: 'Yüz görüntüleri için açık rıza', text: 'Yüz görüntülerimin kimlik doğrulaması için işlenmesine ayrıca açık rıza veriyorum (taslak metin).' }]
    : []),
];

/** Kimlik bilgileri yalnızca bellekte tutulur; tarayıcı deposuna yazılmaz. */
export function useIdentity() {
  const [value, setValue] = useState(empty);
  const set = (patch: Partial<typeof empty>) => setValue((v) => ({ ...v, ...patch }));

  /** Bir bölümün ilk eksiği; tamamsa boş metin. Kayıt sihirbazı adım adım bunu sorar. */
  function missing(part: Part): string {
    const v = value;
    const checks: [unknown, string][] =
      part === 'identity'
        ? [
            [v.firstName.trim() && v.lastName.trim(), 'Adınızı ve soyadınızı yazın.'],
            [/^[1-9]\d{10}$/.test(v.nationalId), 'T.C. kimlik numarası 11 rakam olmalı.'],
            [/^[A-Z]\d{2}[A-Z]\d{5}$/.test(v.serialNo), 'Kimlik seri numarasını kartınızdaki gibi yazın (örnek biçim: A12B34567).'],
            [v.birthDate.length === 10, 'Doğum tarihinizi seçin.'],
          ]
        : part === 'license'
          ? [
              [v.licenseNumber.length >= 5, 'Sürücü belgesi numarasını yazın.'],
              [v.licenseClass, 'Sürücü belgesi sınıfını seçin.'],
              [v.issuedAt.length === 10, 'Belgenin veriliş tarihini seçin.'],
              [v.expiresAt.length === 10, 'Belgenin son geçerlilik tarihini seçin.'],
              [v.front && v.back, 'Sürücü belgesinin ön ve arka yüz fotoğrafını ekleyin.'],
            ]
          : [
              [POSES.every((p) => v.selfie[p.key]), 'Selfie çekimini tamamlayın.'],
            ];
    return checks.find(([ok]) => !ok)?.[1] ?? '';
  }

  /** Eksik varsa hata verir; yoksa API'ye gidecek nesneyi döner. */
  function payload(driver: boolean) {
    const v = value;
    for (const part of driver ? PARTS : (['identity'] as const)) {
      const lack = missing(part);
      if (lack) throw new Error(lack);
    }
    const base = {
      firstName: v.firstName,
      lastName: v.lastName,
      nationalId: v.nationalId,
      serialNo: v.serialNo,
      birthDate: v.birthDate,
      consent: true,
    };
    if (!driver) return base;
    return {
      ...base,
      license: { number: v.licenseNumber, class: v.licenseClass, issuedAt: v.issuedAt, expiresAt: v.expiresAt, front: v.front, back: v.back },
      selfie: v.selfie,
      biometricConsent: true,
    };
  }

  return { value, set, payload, missing };
}

/** Gün, ay, yıl listeleri: doğum ve belge tarihleri için takvimden hızlıdır. */
function DateSelect({ label, onChange, from, to }: { label: string; onChange: (date: string) => void; from: number; to: number }) {
  const [part, setPart] = useState({ d: '', m: '', y: '' });
  function change(patch: Partial<typeof part>) {
    const next = { ...part, ...patch };
    const days = next.m ? new Date(Number(next.y || 2000), Number(next.m), 0).getDate() : 31;
    if (Number(next.d) > days) next.d = '';
    setPart(next);
    onChange(next.d && next.m && next.y ? `${next.y}-${next.m.padStart(2, '0')}-${next.d.padStart(2, '0')}` : '');
  }
  const select = (key: keyof typeof part, name: string, options: [string, string][]) => (
    <select aria-label={`${label}: ${name}`} value={part[key]} onChange={(e) => change({ [key]: e.target.value })}>
      <option value="" disabled>
        {name}
      </option>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="dateparts">
        {select('d', 'Gün', range(1, 31).map((x) => [x, x]))}
        {select('m', 'Ay', MONTHS.map((m, i) => [String(i + 1), m]))}
        {select('y', 'Yıl', range(from, to).reverse().map((x) => [x, x]))}
      </div>
    </fieldset>
  );
}

function DocumentPhoto({ label, value, onChange }: { label: string; value: string; onChange: (data: string) => void }) {
  const { busy, error, run } = useAction();
  return (
    <div className="document">
      <label>
        {label}
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            onChange('');
            run(async () => onChange(await shrink(file)));
          }}
        />
      </label>
      {value && <img className="photo" src={`data:image/jpeg;base64,${value}`} alt={label} />}
      <ErrorText message={error} />
    </div>
  );
}

/** Tümünü veya `part` ile tek bölümü gösterir. Adımlar arasında bölümler gizlenir, silinmez; girilenler kaybolmaz. */
export default function IdentityFields({ model, driver, part }: { model: ReturnType<typeof useIdentity>; driver: boolean; part?: Part }) {
  const show = (p: Part) => !part || part === p;
  const { value: v, set } = model;
  const year = new Date().getFullYear();
  const text = (label: string, key: 'firstName' | 'lastName' | 'nationalId' | 'serialNo' | 'licenseNumber', props: React.InputHTMLAttributes<HTMLInputElement>, clean = (s: string) => s) => (
    <label>
      {label}
      <input {...props} value={v[key]} onChange={(e) => set({ [key]: clean(e.target.value) })} />
    </label>
  );
  const upper = (s: string) => s.toUpperCase().replace(/[İ]/g, 'I').replace(/[^A-Z0-9]/g, '');

  return (
    <>
      <div className="id-part" hidden={!show('identity')}>
      {!part && <h2>Kimlik bilgileri</h2>}
      <p className="muted">Bilgiler şifreli saklanır, yalnızca yönetici görür. Yasaklı madde gibi bir olayda avukatlara ve yetkili birimlere iletilebilir.</p>
      <div className="grid">
        {text('Ad', 'firstName', { maxLength: 50, autoComplete: 'given-name' })}
        {text('Soyad', 'lastName', { maxLength: 50, autoComplete: 'family-name' })}
        {text('T.C. kimlik no', 'nationalId', { inputMode: 'numeric', maxLength: 11, autoComplete: 'off' }, (s) => s.replace(/\D/g, ''))}
        {text('Kimlik seri no', 'serialNo', { maxLength: 9, autoComplete: 'off', placeholder: 'A12B34567' }, upper)}
      </div>
      <DateSelect label="Doğum tarihi" from={year - 100} to={year - 18} onChange={(birthDate) => set({ birthDate })} />
      </div>

      {driver && (
        <>
          <div className="id-part" hidden={!show('license')}>
          {!part && <h2>Sürücü belgesi</h2>}
          <div className="grid">
            {text('Belge no', 'licenseNumber', { maxLength: 12, autoComplete: 'off' }, upper)}
            <label>
              Sınıf
              <select value={v.licenseClass} onChange={(e) => set({ licenseClass: e.target.value })}>
                <option value="" disabled>
                  Seçin
                </option>
                {CLASSES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <DateSelect label="Veriliş tarihi" from={year - 60} to={year} onChange={(issuedAt) => set({ issuedAt })} />
          <DateSelect label="Son geçerlilik tarihi" from={year} to={year + 20} onChange={(expiresAt) => set({ expiresAt })} />
          <div className="grid">
            <DocumentPhoto label="Belgenin ön yüzü" value={v.front} onChange={(front) => set({ front })} />
            <DocumentPhoto label="Belgenin arka yüzü" value={v.back} onChange={(back) => set({ back })} />
          </div>
          </div>
          <div className="id-part" hidden={!show('selfie')}>
          <SelfieCapture value={v.selfie} onChange={(selfie) => set({ selfie })} />
          </div>
        </>
      )}
    </>
  );
}
