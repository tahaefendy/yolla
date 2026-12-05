'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, when, type User } from '../lib/api';
import { useConsents } from '../lib/consent';
import { Confirm, ErrorText, Field, formValues, useAction } from '../lib/ui';

interface State {
  request: {
    status: 'pending' | 'withdrawn' | 'approved' | 'rejected';
    reason?: string;
    createdAt: string;
    dueAt: string;
    review?: { at: string; note: string };
  } | null;
  /** Onayı şu an engelleyen durumlar. */
  blockers: string[];
}

/** Hesap silme: talep, geri çekme ve sonucu. Silme yönetici onayıyla yapılır. */
export default function DeletionSection({ me, token }: { me: User; token: string }) {
  const [state, setState] = useState<State | null>(null);
  const { busy, error, run } = useAction();
  const { ask, dialog } = useConsents();
  const load = useCallback(async () => setState(await api<State>('/account/deletion', undefined, token)), [token]);

  useEffect(() => {
    run(load);
    // run her çizimde yenilenir; yalnızca load değişince çalışmalı.
  }, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    const ok = await ask([
      {
        title: 'Hesap silme talebi',
        text: 'Talebim yönetici onayıyla sonuçlanınca hesabımın ve kişisel bilgilerimin kalıcı olarak silineceğini anlıyorum.',
      },
    ]);
    if (!ok) return;
    run(async () => {
      const reason = String(f.get('reason') ?? '').trim();
      setState(await api<State>('/account/deletion', { password: f.get('password'), ...(reason ? { reason } : {}) }, token));
      form.reset();
    });
  }

  const request = state?.request;
  const pending = request?.status === 'pending';
  const admin = me.roles.includes('admin');

  return (
    <section className="card danger-zone" aria-labelledby="sil">
      {dialog}
      <div>
        <h2 id="sil">Hesabı sil</h2>
        <p className="muted">Silme talebiniz en geç 7 gün içinde yönetici tarafından sonuçlandırılır. Onaylanırsa geri alınamaz.</p>
      </div>
      {admin ? (
        <p className="muted">Yönetici hesabı silinemez.</p>
      ) : pending ? (
        <div role="status">
          <p>
            <span className="status wait">Silme talebi bekliyor</span>
          </p>
          <p>
            {when(request.createdAt)} tarihinde gönderildi; son sonuçlandırma {when(request.dueAt)}.
          </p>
          {state!.blockers.length > 0 && (
            <>
              <p>Talebinizin onaylanabilmesi için şunlar çözülmeli:</p>
              <ul>
                {state!.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
              <p className="muted">
                Kalan bakiyeniz için <a href="/panel/bakiye">Bakiyem</a> sayfasından çekim talebi açın; asgari tutarın altındaysa
                tamamını çekebilirsiniz.
              </p>
            </>
          )}
          <Confirm
            label="Talebi geri çek"
            effect="Hesabınız silinmez."
            onConfirm={async () => setState(await api<State>('/account/deletion/withdraw', {}, token))}
          />
        </div>
      ) : (
        <details>
          <summary>Ayrıntılar ve silme talebi</summary>
          {request?.status === 'rejected' && <p className="notice">Önceki talebiniz reddedildi: {request.review?.note}</p>}
          <p>
            Onaylanınca adınız, e-postanız, telefonunuz, profil ve gönderi fotoğraflarınız silinir; açık ilan ve teklifleriniz kapanır.
            Teklif geçmişiniz yoksa kimlik belgeleriniz de silinir; varsa kimlik kaydınız olası yasal inceleme için şifreli saklanır.
            Teslimat kanıt fotoğrafları ve yorumsuz puanlar kayıtta kalır. Bakiyeniz, bloke ücretiniz, açık çekiminiz veya süren bir
            taşımanız varken talep onaylanamaz. Bakiyenizi <a href="/panel/bakiye">Bakiyem</a> sayfasından çekebilirsiniz;
            silme talebi beklerken kalan tutar asgari çekim sınırının altında olsa da tamamı çekilebilir.
          </p>
          {state && state.blockers.length > 0 && (
            <ul>
              {state.blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
          <form onSubmit={submit}>
            <label>
              Gerekçe (isteğe bağlı)
              <textarea name="reason" maxLength={500} rows={3} />
            </label>
            <Field label="Parolanız" name="password" type="password" autoComplete="current-password" />
            <button className="danger-btn" disabled={busy}>
              Silme talebi gönder
            </button>
          </form>
        </details>
      )}
      <ErrorText message={error} />
    </section>
  );
}
