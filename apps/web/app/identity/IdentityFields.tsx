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
  consent: false,
  licenseNumber: '',
  licenseClass: '',
  issuedAt: '',
  expiresAt: '',
  front: '',
  back: '',
  selfie: {} as Selfie,
  biometricConsent: false,
};

/** Kimlik bilgileri yalnızca bellekte tutulur; tarayıcı deposuna yazılmaz. */
export function useIdentity() {
  const [value, setValue] = useState(empty);
  const set = (patch: Partial<typeof empty>) => setValue((v) => ({ ...v, ...patch }));

  /** Eksik varsa hata verir; yoksa API'ye gidecek nesneyi döner. */
  function payload(driver: boolean) {
    const v = value;
    const need = (ok: unknown, message: string) => {
      if (!ok) throw new Error(message);
    };
    need(v.firstName.trim() && v.lastName.trim(), 'Adınızı ve soyadınızı yazın.');
    need(/^[1-9]\d{10}$/.test(v.nationalId), 'T.C. kimlik numarası 11 rakam olmalı.');
    need(/^[A-Z]\d{2}[A-Z]\d{5}$/.test(v.serialNo), 'Kimlik seri numarasını kartınızdaki gibi yazın (örnek biçim: A12B34567).');
    need(v.birthDate.length === 10, 'Doğum tarihinizi seçin.');
    need(v.consent, 'Kimlik bilgilerinin işlenmesine onay verin.');
    const base = {
      firstName: v.firstName,
      lastName: v.lastName,
      nationalId: v.nationalId,
      serialNo: v.serialNo,
      birthDate: v.birthDate,
      consent: true,
    };
    if (!driver) return base;
    need(v.licenseNumber.length >= 5, 'Sürücü belgesi numarasını yazın.');
    need(v.licenseClass, 'Sürücü belgesi sınıfını seçin.');
    need(v.issuedAt.length === 10, 'Belgenin veriliş tarihini seçin.');
    need(v.expiresAt.length === 10, 'Belgenin son geçerlilik tarihini seçin.');
    need(v.front && v.back, 'Sürücü belgesinin ön ve arka yüz fotoğrafını ekleyin.');
    need(POSES.every((p) => v.selfie[p.key]), 'Selfie çekimini tamamlayın.');
    need(v.biometricConsent, 'Selfie görüntülerinin işlenmesine onay verin.');
    return {
      ...base,
      license: { number: v.licenseNumber, class: v.licenseClass, issuedAt: v.issuedAt, expiresAt: v.expiresAt, front: v.front, back: v.back },
      selfie: v.selfie,
      biometricConsent: true,
    };
  }

  return { value, set, payload };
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

export default function IdentityFields({ model, driver }: { model: ReturnType<typeof useIdentity>; driver: boolean }) {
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
      <h2>Kimlik bilgileri</h2>
      <p className="muted">Bilgiler şifreli saklanır, yalnızca yönetici görür. Yasaklı madde gibi bir olayda avukatlara ve yetkili birimlere iletilebilir.</p>
      <div className="grid">
        {text('Ad', 'firstName', { maxLength: 50, autoComplete: 'given-name' })}
        {text('Soyad', 'lastName', { maxLength: 50, autoComplete: 'family-name' })}
        {text('T.C. kimlik no', 'nationalId', { inputMode: 'numeric', maxLength: 11, autoComplete: 'off' }, (s) => s.replace(/\D/g, ''))}
        {text('Kimlik seri no', 'serialNo', { maxLength: 9, autoComplete: 'off', placeholder: 'A12B34567' }, upper)}
      </div>
      <DateSelect label="Doğum tarihi" from={year - 100} to={year - 18} onChange={(birthDate) => set({ birthDate })} />
      <label className="inline">
        <input type="checkbox" checked={v.consent} onChange={(e) => set({ consent: e.target.checked })} />
        Kimlik bilgilerimin doğrulama ve olası yasal bildirim için işlenmesini kabul ediyorum (taslak metin).
      </label>

      {driver && (
        <>
          <h2>Sürücü belgesi</h2>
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
          <SelfieCapture value={v.selfie} onChange={(selfie) => set({ selfie })} />
          <label className="inline">
            <input type="checkbox" checked={v.biometricConsent} onChange={(e) => set({ biometricConsent: e.target.checked })} />
            Yüz görüntülerimin kimlik doğrulaması için işlenmesine ayrıca açık rıza veriyorum (taslak metin).
          </label>
        </>
      )}
    </>
  );
}
