'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Footer from '../../../Footer';
import Header from '../../../Header';
import PageHero from '../../../PageHero';
import IdentityFields, { identityConsents, useIdentity } from '../../../identity/IdentityFields';
import VerificationPanel from '../../../identity/VerificationPanel';
import { api, ApiError, readSession, refreshSessionUser, when, writeSession, type Session, type User } from '../../../lib/api';
import { useConsents } from '../../../lib/consent';
import { ErrorText, useAction } from '../../../lib/ui';

/** Gönderici hesabından sürücü başvurusu. Onay yöneticinindir. */
export default function DriverApplication() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<User | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const s = readSession();
    if (!s) return router.replace('/giris');
    setSession(s);
  }, [router]);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      const user = await api<User>('/me', undefined, session.token);
      refreshSessionUser(user);
      if (user.roles.includes('driver')) return router.replace('/panel/surucu');
      setMe(user);
      setError('');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        writeSession(null);
        return router.replace('/giris');
      }
      setError(e instanceof Error ? e.message : 'Beklenmeyen hata.');
    }
  }, [session, router]);

  useEffect(() => {
    load();
  }, [load]);

  if (!session) return null;
  const application = me?.driverApplication;

  return (
    <>
      <Header />
      <PageHero narrow eyebrow={['Sürücü', 'başvuru']} title="Sürücü başvurusu" description="Taşıma yapabilmek için sürücü belgeniz ve selfie ile başvurun." />
      <main id="icerik" className="narrow after-hero">
        <ErrorText message={error} />
        {!me ? (
          !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
        ) : (
          <>
            <p className="notice" role="status">
              <strong>Önce sürücü başvurusunda bulunmalısınız.</strong> Yolculuk eklemek ve sürücü teklifi göndermek, başvurunuz yönetici
              tarafından onaylanınca açılır. Gönderici işlemleriniz bu sırada devam eder.
            </p>
            {me.verification !== 'approved' ? (
              <>
                <p>Sürücü başvurusu için önce kimlik doğrulamanız onaylanmalı.</p>
                <VerificationPanel me={me} token={session.token} reload={load} />
              </>
            ) : application?.status === 'pending' ? (
              <p className="success" role="status">
                Başvurunuz {when(application.submittedAt)} tarihinde alındı; yönetici inceliyor. Sonuç bildirimlerinize düşer.
              </p>
            ) : (
              <>
                {application?.status === 'rejected' && <p className="notice">Önceki başvurunuz reddedildi: {application.note}</p>}
                <ApplicationForm token={session.token} reload={load} />
              </>
            )}
            <p>
              <Link href="/panel/gonderici">Gönderici paneline dön</Link>
            </p>
          </>
        )}
      </main>
      <Footer compact />
    </>
  );
}

function ApplicationForm({ token, reload }: { token: string; reload: () => Promise<void> }) {
  const model = useIdentity();
  const { busy, error, run } = useAction();
  const { ask, dialog } = useConsents();

  function submit(e: FormEvent) {
    e.preventDefault();
    run(async () => {
      const identity = model.payload(true);
      if (!(await ask(identityConsents(true)))) return;
      await api('/driver-application', { identity }, token);
      await reload();
    });
  }

  return (
    <form className="card verification" onSubmit={submit} noValidate>
      <p className="muted">T.C. kimlik numaranız onaylı kimliğinizle aynı olmalı.</p>
      <IdentityFields model={model} driver />
      <button disabled={busy}>{busy ? 'Gönderiliyor…' : 'Sürücü başvurusunu gönder'}</button>
      <ErrorText message={error} />
      {dialog}
    </form>
  );
}
