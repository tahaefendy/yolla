'use client';

import type { FormEvent } from 'react';
import { api, type User } from '../lib/api';
import { ErrorText, useAction } from '../lib/ui';
import IdentityFields, { useIdentity } from './IdentityFields';

/** Panelde doğrulama durumu; gerekirse belgelerin yeniden gönderimi. */
export default function VerificationPanel({ me, token, reload }: { me: User; token: string; reload: () => Promise<void> }) {
  const model = useIdentity();
  const { busy, error, run } = useAction();
  const expired = me.verification === 'approved' && me.licenseExpired && me.roles.includes('driver');

  if (me.verification === 'approved' && !expired) return null;
  if (me.verification === 'pending') {
    return (
      <p className="notice" role="status">
        <strong>Kimlik başvurunuz inceleniyor.</strong> Yönetici onaylayınca ilan ekleyebilirsiniz.
      </p>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    run(async () => {
      await api('/identity', { identity: model.payload(me.roles.includes('driver')) }, token);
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
      <button disabled={busy}>{busy ? 'Gönderiliyor…' : 'Doğrulamaya gönder'}</button>
      <ErrorText message={error} />
    </form>
  );
}
