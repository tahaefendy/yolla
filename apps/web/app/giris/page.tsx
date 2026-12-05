'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, writeSession, type Session } from '../lib/api';
import Header from '../Header';
import Globe from '../home/Globe';
import { useConsents } from '../lib/consent';
import IdentityFields, { useIdentity, type Part, identityConsents } from '../identity/IdentityFields';
import { dateText, readDraft, type Draft } from '../lib/draft';
import { emailProblem, normalizePhone, PHONE_PROBLEM } from '../../../../packages/core/src/contact.ts';
import { ErrorText, Field, formValues, PhoneField, useAction } from '../lib/ui';
import './auth.css';

type Step =
  | { mode: 'login' }
  | { mode: 'register' }
  | { mode: 'forgot' }
  | { mode: 'reset'; email: string; devCode?: string }
  | { mode: 'verify'; email: string; password: string; devCode?: string };

export default function SignIn() {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ mode: 'login' });
  const { busy, error, run } = useAction();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  // Rol ana sayfada veya bağlantıda seçildiyse yeniden sorulmaz; "Değiştir" adımı geri getirir.
  const [askRole, setAskRole] = useState(true);
  const identity = useIdentity();
  const { ask, dialog } = useConsents();
  // Doğrulama adımından geri dönülünce girilen bilgiler kaybolmasın.
  const [started, setStarted] = useState(false);
  const [page, setPage] = useState(0);
  const [stepError, setStepError] = useState('');

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const saved = readDraft();
    setDraft(saved?.role && saved.from && saved.to ? saved : null);
    const wanted = query.get('rol') ?? saved?.role;
    if (wanted === 'sender' || wanted === 'driver') {
      setRoles([wanted]);
      setAskRole(false);
    }
    if (query.has('kayit')) setStep({ mode: 'register' });
  }, []);

  useEffect(() => {
    if (step.mode === 'register') setStarted(true);
  }, [step.mode]);

  const toggle = (name: string) => setRoles((r) => (r.includes(name) ? r.filter((x) => x !== name) : [...r, name]));

  /** Kayıt adımları; sürücü seçilirse belge ve selfie eklenir. */
  const driver = roles.includes('driver');
  const pages: { title: string; hint: string; part?: Part; own?: 'role' | 'account' }[] = [
    ...(askRole ? [{ title: 'Ne yapacaksınız?', hint: 'İkisini birden de seçebilirsiniz.', own: 'role' as const }] : []),
    { title: 'Hesap bilgileri', hint: 'Giriş yapmak ve size ulaşmak için.', own: 'account' },
    { title: 'Kimlik', hint: 'Güvenlik için her hesap yönetici onayından geçer.', part: 'identity' },
    ...(driver
      ? [
          { title: 'Sürücü belgesi', hint: 'Belge bilgileri ve iki yüzünün fotoğrafı.', part: 'license' as const },
          { title: 'Selfie', hint: 'Kameraya birkaç poz verin; birkaç saniye sürer.', part: 'selfie' as const },
        ]
      : []),
  ];
  const current = pages[Math.min(page, pages.length - 1)]!;
  const lastPage = page >= pages.length - 1;

  /** Görünen adımın ilk eksiği. */
  function lack(form: HTMLFormElement): string {
    if (current.own === 'role') return roles.length ? '' : 'En az bir rol seçin.';
    if (current.own === 'account') {
      const get = (n: string) => String((form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? '');
      const badEmail = emailProblem(get('email'));
      if (badEmail) return badEmail;
      if (!normalizePhone(get('phone'))) return PHONE_PROBLEM;
      if (get('password').length < 10) return 'Parola en az 10 karakter olmalı.';
      return '';
    }
    return current.part ? identity.missing(current.part) : '';
  }

  function next(form: HTMLFormElement) {
    const missingNow = lack(form);
    setStepError(missingNow);
    if (!missingNow) setPage(page + 1);
  }

  function onRegister(e: FormEvent<HTMLFormElement>) {
    const missingNow = lack(e.currentTarget);
    setStepError(missingNow);
    if (missingNow) return e.preventDefault();
    if (!lastPage) {
      e.preventDefault();
      next(e.currentTarget);
      return;
    }
    submitRegister(e);
  }

  async function login(email: string, password: string) {
    const session = await api<Session>('/auth/login', { email, password });
    writeSession(session);
    router.push(session.user.roles.includes('admin') ? '/yonetim' : '/panel');
  }

  function submitLogin(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    run(() => login(String(f.get('email')), String(f.get('password'))));
  }

  function submitRegister(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const email = String(f.get('email'));
    const password = String(f.get('password'));
    const phone = String(f.get('phone'));
    run(async () => {
      if (roles.length === 0) throw new Error('En az bir rol seçin.');
      const badEmail = emailProblem(email);
      if (badEmail) throw new Error(badEmail);
      if (!normalizePhone(phone)) throw new Error(PHONE_PROBLEM);
      if (password.length < 10) throw new Error('Parola en az 10 karakter olmalı.');
      const driving = roles.includes('driver');
      const identityData = identity.payload(driving);
      if (!(await ask(identityConsents(driving)))) return;
      const res = await api<{ devCode?: string }>('/auth/register', {
        email,
        password,
        phone,
        roles,
        identity: identityData,
      });
      setStep({ mode: 'verify', email, password, devCode: res.devCode });
    });
  }

  function submitVerify(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    if (step.mode !== 'verify') return;
    run(async () => {
      try {
        await api('/auth/verify', { email: step.email, password: step.password, code: f.get('code') });
      } catch (err) {
        // Bu arada aynı kimlikle başka hesap doğrulandıysa kayıt silinmiştir; kayıt ekranına dönülür.
        if (err instanceof ApiError && err.status === 409) setStep({ mode: 'register' });
        throw err;
      }
      await login(step.email, step.password);
    });
  }

  function submitForgot(e: FormEvent<HTMLFormElement>) {
    const email = String(formValues(e).get('email'));
    run(async () => {
      const res = await api<{ devCode?: string }>('/auth/forgot', { email });
      setStep({ mode: 'reset', email, devCode: res.devCode });
    });
  }

  function submitReset(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    if (step.mode !== 'reset') return;
    run(async () => {
      const password = String(f.get('password'));
      await api('/auth/reset', { email: step.email, code: f.get('code'), password });
      await login(step.email, password);
    });
  }

  return (
    <>
      <Header />
      <main id="icerik" className="auth">
      {dialog}
      <div className="auth-split">
      <div className="auth-box">
      {draft ? (
        <p className="auth-draft">
          <span className="muted">{draft.role === 'sender' ? 'Gönderi' : 'Yolculuk'} hazır:</span>{' '}
          <strong>
            {draft.from} → {draft.to}
          </strong>
          {draft.date && <span className="muted"> · {dateText(draft.date)}</span>}
        </p>
      ) : (
        <p className="auth-draft muted">Deneme süresince ücret alınmaz.</p>
      )}

      {step.mode === 'login' && (
        <form key="login" className="card auth-card" onSubmit={submitLogin}>
          <h1>Tekrar hoş geldiniz</h1>
          <Field label="E-posta" name="email" type="email" autoComplete="email" />
          <Field label="Parola" name="password" type="password" autoComplete="current-password" />
          <button type="button" className="link forgot" onClick={() => setStep({ mode: 'forgot' })}>
            Parolamı unuttum
          </button>
          <button disabled={busy}>Giriş yap</button>
          <p className="switch">
            Hesabınız yok mu?{' '}
            <button type="button" className="link" onClick={() => setStep({ mode: 'register' })}>
              Kayıt olun
            </button>
          </p>
          <ErrorText message={error} />
        </form>
      )}

      {started && (
        <form key="register" className="card auth-card" onSubmit={onRegister} hidden={step.mode !== 'register'} noValidate>
          <div className="auth-progress" aria-hidden="true">
            {pages.map((p, i) => (
              <i key={p.title} className={i <= page ? 'on' : undefined} />
            ))}
          </div>
          <p className="muted step-count">
            Adım {Math.min(page, pages.length - 1) + 1} / {pages.length}
          </p>
          <h1>{current.title}</h1>
          <p className="muted hint">{current.hint}</p>
          {!askRole && page === 0 && (
            <p className="muted role-note">
              Seçiminiz: <strong>{driver ? 'Yola çıkacağım' : 'Gönderi göndereceğim'}</strong> ·{' '}
              <button type="button" className="link" onClick={() => { setStepError(''); setAskRole(true); }}>
                Değiştir
              </button>
            </p>
          )}

          <div className="id-part" hidden={current.own !== 'role'}>
            <div className="role-pick">
              {(
                [
                  ['sender', 'Gönderi göndereceğim', 'Paketimi başka şehre yollamak istiyorum.', 'm3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10'],
                  ['driver', 'Yola çıkacağım', 'Yolumdaki gönderileri taşıyıp kazanmak istiyorum. Sürücü belgesi ve selfie istenir.', 'M5 16v3m14-3v3M3 16v-4l2.5-6h13L21 12v4H3Zm0-4h18M7 14h.01M17 14h.01'],
                ] as const
              ).map(([role, title, text, icon]) => (
                <label key={role} className="role-option">
                  <input type="checkbox" checked={roles.includes(role)} onChange={() => toggle(role)} />
                  <span>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={icon} />
                    </svg>
                    <strong>{title}</strong>
                    <small>{text}</small>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="id-part" hidden={current.own !== 'account'}>
            <Field label="E-posta" name="email" type="email" autoComplete="email" placeholder="adiniz@gmail.com" />
            <PhoneField label="Cep telefonu" name="phone" />
            <Field label="Parola (en az 10 karakter)" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} />
          </div>

          <div className="id-part" hidden={!current.part}>
            <IdentityFields model={identity} driver={driver} part={current.part ?? 'identity'} />
          </div>

          <div className="auth-nav">
            {page > 0 ? (
              <button type="button" className="secondary" onClick={() => { setStepError(''); setPage(page - 1); }}>
                ← Geri
              </button>
            ) : (
              <span />
            )}
            {lastPage ? (
              <button disabled={busy}>{busy ? 'Gönderiliyor…' : 'Kaydı tamamla'}</button>
            ) : (
              // Ara adımda form gönderilmez; tarayıcı boş alanları erkenden kırmızıya boyamasın.
              <button type="button" onClick={(e) => next(e.currentTarget.form!)}>
                Devam →
              </button>
            )}
          </div>
          <ErrorText message={stepError || error} />
          <p className="switch">
            Hesabınız var mı?{' '}
            <button type="button" className="link" onClick={() => setStep({ mode: 'login' })}>
              Giriş yapın
            </button>
          </p>
        </form>
      )}

      {step.mode === 'forgot' && (
        <form key="forgot" className="card auth-card" onSubmit={submitForgot}>
          <h1>Parola sıfırlama</h1>
          <Field label="E-posta" name="email" type="email" autoComplete="email" />
          <button disabled={busy}>Kod gönder</button>
          <button type="button" className="link" onClick={() => setStep({ mode: 'login' })}>
            Girişe dön
          </button>
          <ErrorText message={error} />
        </form>
      )}

      {step.mode === 'reset' && (
        <form key="reset" className="card auth-card" onSubmit={submitReset}>
          <h1>Yeni parola</h1>
          <p>{step.email} kayıtlıysa 6 haneli bir kod gönderildi.</p>
          {step.devCode && (
            <p className="notice">
              Geliştirme modu: kodunuz <strong>{step.devCode}</strong>
            </p>
          )}
          <Field label="Kod" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" />
          <Field label="Yeni parola (en az 10 karakter)" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} />
          <button disabled={busy}>Parolayı değiştir</button>
          <button type="button" className="link" onClick={() => setStep({ mode: 'login' })}>
            Girişe dön
          </button>
          <ErrorText message={error} />
        </form>
      )}

      {step.mode === 'verify' && (
        <form key="verify" className="card auth-card" onSubmit={submitVerify}>
          <h1>Doğrulama</h1>
          <p>{step.email} adresi için 6 haneli kodu girin. Ardından kimlik başvurunuz yönetici onayına gider.</p>
          {step.devCode && (
            <p className="notice">
              Geliştirme modu: e-posta gönderilmiyor. Kodunuz <strong>{step.devCode}</strong>
            </p>
          )}
          {!step.devCode && (
            <p className="muted">
              Kod gelmediyse bu adresle zaten bir hesabınız olabilir.{' '}
              <button type="button" className="link" onClick={() => setStep({ mode: 'login' })}>
                Giriş yapın
              </button>
            </p>
          )}
          <Field label="Kod" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" />
          <button disabled={busy}>Doğrula</button>
          <button type="button" className="link" onClick={() => setStep({ mode: 'register' })}>
            Yeni kod için kayda dön
          </button>
          <ErrorText message={error} />
        </form>
      )}
      </div>
      <aside className="auth-visual" aria-label="Yolla hakkında">
        <div className="auth-globe" aria-hidden="true">
          <Globe />
        </div>
        <div className="auth-visual-copy">
          <p className="auth-quote">Paketin, zaten o şehre giden biriyle yola çıksın.</p>
          <ul>
            <li>Her üyenin kimliği yönetici tarafından onaylanır.</li>
            <li>Paket, alıcının verdiği teslim koduyla teslim edilir.</li>
            <li>Ücret mesafe ve boyuta göre baştan bellidir.</li>
          </ul>
        </div>
      </aside>
      </div>
      </main>
    </>
  );
}
