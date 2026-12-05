'use client';

import type { FormEvent } from 'react';
import { api, type User } from '../lib/api';
import { ErrorText, useAction } from '../lib/ui';
import { useConsents } from '../lib/consent';
import IdentityFields, { identityConsents, useIdentity } from './IdentityFields';

/** Panelde doğrulama durumu; gerekirse belgelerin yeniden gönderimi. */
export default function VerificationPanel({ me, token, reload }: { me: User; token: string; reload: () => Promise<void> }) {
  const model = useIdentity();
  const { busy, error, run } = useAction();
  const { ask, dialog } = useConsents();
  const expired = me.verification === 'approved' && me.licenseExpired && me.roles.includes('driver');

  if (me.verification === 'approved' && !expired) return null;
  if (me.verification === 'pending') {
    return (
      <p className="notice" role="status">
        <strong>Hesabınız yönetici onayı bekliyor.</strong> Onaylanana kadar ilan ekleyemez, teklif gönderemez veya kabul edemezsiniz.
      </p>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    run(async () => {
      const driver = me.roles.includes('driver');
      const identity = model.payload(driver);
      if (!(await ask(identityConsents(driver)))) return;
      await api('/identity', { identity }, token);
      await reload();
    });
  }

  return (
    <form className="card verification" onSubmit={submit} noValidate>
      <p className="notice">
        {expired
          ? 'Sürücü belgenizin süresi dolmuş. Güncel belgeyi gönderin.'
          : me.verification === 'rejected'
            ? `Başvurunuz reddedildi: ${me.verificationNote}`
            : 'İlan ekleyebilmek için kimlik doğrulaması gerekiyor.'}
      </p>
      <IdentityFields model={model} driver={me.roles.includes('driver')} />
      <button disabled={busy}>{busy ? 'Gönderiliyor…' : 'Yönetici onayına gönder'}</button>
      <ErrorText message={error} />
      {dialog}
    </form>
  );
}
