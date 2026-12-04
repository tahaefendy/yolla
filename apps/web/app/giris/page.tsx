'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, writeSession, type Session } from '../lib/api';
import Header from '../Header';
import IdentityFields, { useIdentity } from '../identity/IdentityFields';
import { dateText, readDraft, type Draft } from '../lib/draft';
import { ErrorText, Field, formValues, useAction } from '../lib/ui';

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
  const identity = useIdentity();
  // Doğrulama adımından geri dönülünce girilen bilgiler kaybolmasın.
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const saved = readDraft();
    setDraft(saved?.ready ? saved : null);
    const wanted = query.get('rol') ?? saved?.role;
    if (wanted === 'sender' || wanted === 'driver') setRoles([wanted]);
    if (query.has('kayit')) setStep({ mode: 'register' });
  }, []);

  useEffect(() => {
    if (step.mode === 'register') setStarted(true);
  }, [step.mode]);

  const toggle = (name: string) => setRoles((r) => (r.includes(name) ? r.filter((x) => x !== name) : [...r, name]));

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
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Geçerli bir e-posta yazın.');
      if (phone.trim().length < 10) throw new Error('Telefon numaranızı yazın.');
      if (password.length < 10) throw new Error('Parola en az 10 karakter olmalı.');
      const res = await api<{ devCode?: string }>('/auth/register', {
        email,
        password,
        phone,
        roles,
        identity: identity.payload(roles.includes('driver')),
      });
      setStep({ mode: 'verify', email, password, devCode: res.devCode });
    });
  }

  function submitVerify(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    if (step.mode !== 'verify') return;
    run(async () => {
      await api('/auth/verify', { email: step.email, password: step.password, code: f.get('code') });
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
      <aside>
        <h2>{draft ? 'Bilgileriniz hazır' : 'Yolla’ya hoş geldiniz'}</h2>
        {draft ? (
          <>
            <dl className="summary">
              <dt>İşlem</dt>
              <dd>{draft.role === 'sender' ? 'Gönderi yollama' : 'Yolculuk ekleme'}</dd>
              <dt>Güzergâh</dt>
              <dd>
                {draft.from} → {draft.to}
              </dd>
              <dt>Gün</dt>
              <dd>{dateText(draft.date)}</dd>
            </dl>
            <p>Giriş yaptıktan sonra bu bilgiler panelinizde hazır olacak.</p>
          </>
        ) : (
          <ul>
            <li>Güzergâhınızı ve zamanınızı girin.</li>
            <li>Uygun eşleşmeleri puanıyla görün.</li>
            <li>Deneme süresince ücret alınmaz.</li>
          </ul>
        )}
      </aside>
      <div>

      {step.mode === 'login' && (
        <form key="login" className="card" onSubmit={submitLogin}>
          <h1>Giriş</h1>
          <Field label="E-posta" name="email" type="email" autoComplete="email" />
          <Field label="Parola" name="password" type="password" autoComplete="current-password" />
          <button disabled={busy}>Giriş yap</button>
          <button type="button" className="link" onClick={() => setStep({ mode: 'register' })}>
            Hesabım yok, kayıt olacağım
          </button>
          <button type="button" className="link" onClick={() => setStep({ mode: 'forgot' })}>
            Parolamı unuttum
          </button>
          <ErrorText message={error} />
        </form>
      )}

      {started && (
        <form key="register" className="card" onSubmit={submitRegister} hidden={step.mode !== 'register'} noValidate>
          <h1>Kayıt</h1>
          <fieldset>
            <legend>Rolüm</legend>
            <label className="inline">
              <input type="checkbox" checked={roles.includes('sender')} onChange={() => toggle('sender')} /> Gönderici
            </label>
            <label className="inline">
              <input type="checkbox" checked={roles.includes('driver')} onChange={() => toggle('driver')} /> Sürücü (sürücü belgesi ve selfie istenir)
            </label>
          </fieldset>
          <IdentityFields model={identity} driver={roles.includes('driver')} />
          <h2>İletişim ve giriş</h2>
          <Field label="E-posta" name="email" type="email" autoComplete="email" />
          <Field label="Telefon" name="phone" type="tel" autoComplete="tel" minLength={10} maxLength={20} />
          <Field label="Parola (en az 10 karakter)" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} />
          <button disabled={busy}>{busy ? 'Gönderiliyor…' : 'Kayıt ol'}</button>
          <button type="button" className="link" onClick={() => setStep({ mode: 'login' })}>
            Hesabım var
          </button>
          <ErrorText message={error} />
        </form>
      )}

      {step.mode === 'forgot' && (
        <form key="forgot" className="card" onSubmit={submitForgot}>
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
        <form key="reset" className="card" onSubmit={submitReset}>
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
        <form key="verify" className="card" onSubmit={submitVerify}>
          <h1>Doğrulama</h1>
          <p>{step.email} adresi için 6 haneli kodu girin.</p>
          {step.devCode && (
            <p className="notice">
              Geliştirme modu: e-posta gönderilmiyor. Kodunuz <strong>{step.devCode}</strong>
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
      </main>
    </>
  );
}
