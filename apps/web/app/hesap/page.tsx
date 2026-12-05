'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, readSession, writeSession, type Session, type User } from '../lib/api';
import Header from '../Header';
import { ErrorText, Field, formValues, useAction } from '../lib/ui';

interface Block {
  id: string;
  name: string;
}

export default function Account() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<User | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const { error, run } = useAction();
  const deletion = useAction();

  useEffect(() => {
    const s = readSession();
    if (!s) return router.replace('/giris');
    setSession(s);
  }, [router]);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      setMe(await api<User>('/me', undefined, session.token));
      setBlocks(await api<Block[]>('/blocks', undefined, session.token));
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      writeSession(null);
      router.replace('/giris');
    }
  }, [session, router]);

  useEffect(() => {
    run(load);
    // run her çizimde yenilenir; yalnızca load değişince çalışmalı.
  }, [load]);

  function remove(e: FormEvent<HTMLFormElement>) {
    const password = formValues(e).get('password');
    deletion.run(async () => {
      await api('/account/delete', { password }, session!.token);
      writeSession(null);
      router.replace('/');
    });
  }

  if (!session) return null;

  return (
    <>
      <Header />
      <main id="icerik">
      <h1>Hesabım</h1>
      <ErrorText message={error} />

      {me && (
        <section className="card">
          <h2>{me.name}</h2>
          <p className="muted">{me.email}</p>
        </section>
      )}

      <section>
        <h2>Engellediklerim</h2>
        {blocks.length === 0 && <p className="muted">Engellediğiniz kimse yok.</p>}
        <ul className="list">
          {blocks.map((b) => (
            <li key={b.id} className="card bar">
              <span className="grow">{b.name}</span>
              <button
                className="secondary"
                onClick={() =>
                  run(async () => {
                    await api(`/blocks/${b.id}/remove`, {}, session.token);
                    await load();
                  })
                }
              >
                Engeli kaldır
              </button>
            </li>
          ))}
        </ul>
      </section>

      <details className="card">
        <summary>Hesabımı sil</summary>
        <p>
          Adınız, e-postanız, telefonunuz ve gönderi fotoğraflarınız silinir; açık ilan ve teklifleriniz kapanır. Teklif
          geçmişiniz yoksa kimlik belgeleriniz de silinir. Teklif geçmişiniz varsa kimlik kaydınız olası yasal inceleme
          için şifreli olarak saklanır. Teslimat kanıt fotoğrafları ve yorumsuz puanlar kayıtta kalır. Bloke taşıma ücretiniz
          veya süren bir taşımanız varken hesap silinemez. Geri alınamaz.
        </p>
        <form onSubmit={remove}>
          <Field label="Parolanız" name="password" type="password" autoComplete="current-password" />
          <button disabled={deletion.busy}>Hesabımı kalıcı olarak sil</button>
          <ErrorText message={deletion.error} />
        </form>
      </details>
      </main>
    </>
  );
}
