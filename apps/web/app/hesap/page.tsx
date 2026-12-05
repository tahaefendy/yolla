'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, readSession, refreshSessionUser, writeSession, type Session, type User } from '../lib/api';
import { useOnNotice } from '../lib/live';
import { Avatar, AvatarEditor } from '../lib/avatar';
import Footer from '../Footer';
import Header from '../Header';
import PageHero from '../PageHero';
import DeletionSection from './DeletionSection';
import { ErrorText, useAction } from '../lib/ui';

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
      setMe(user);
      setBlocks(await api<Block[]>('/blocks', undefined, session.token));
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      writeSession(null);
      router.replace('/giris');
    }
  }, [session, router]);
  useOnNotice(load);

  useEffect(() => {
    run(load);
    // run her çizimde yenilenir; yalnızca load değişince çalışmalı.
  }, [load]);

  if (!session) return null;

  const roleText = me ? me.roles.map((r) => ({ sender: 'Gönderici', driver: 'Sürücü', admin: 'Yönetici' })[r]).join(' · ') : '';
  const letters = me
    ? me.name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toLocaleUpperCase('tr-TR'))
        .join('')
    : '';
  const VERIFY: Record<User['verification'], string> = {
    none: 'Gönderilmedi',
    pending: 'Yönetici inceliyor',
    approved: 'Onaylandı',
    rejected: 'Reddedildi',
  };

  return (
    <>
      <Header />
      <PageHero
        eyebrow={['Hesap', 'profil ve güvenlik']}
        title="Hesabım"
        description="Profil bilgilerinizi görün, engellediğiniz kişileri yönetin veya hesabınızı kapatın."
        aside={
          me && (
            <div className="hero-figure account-figure">
              <Avatar userId={me.id} version={me.avatar} token={session.token} fallback={letters} className="avatar" />
              <div>
                <strong>{me.name}</strong>
                <small>{me.email}</small>
              </div>
            </div>
          )
        }
      />
      <main id="icerik" className="after-hero">
        <ErrorText message={error} />
        <div className="account-grid">
          {me && (
            <section className="card account-card" aria-labelledby="foto">
              <div className="section-title">
                <h2 id="foto">Profil fotoğrafı</h2>
              </div>
              <AvatarEditor
                me={me}
                token={session.token}
                fallback={letters}
                onChange={(user) => {
                  setMe(user);
                  refreshSessionUser(user);
                }}
              />
            </section>
          )}

          <section className="card account-card" aria-labelledby="profil">
            <div className="section-title">
              <h2 id="profil">Profil</h2>
            </div>
            {me ? (
              <dl className="facts-list">
                <div>
                  <dt>Ad soyad</dt>
                  <dd>{me.name}</dd>
                </div>
                <div>
                  <dt>E-posta</dt>
                  <dd>{me.email}</dd>
                </div>
                <div>
                  <dt>Rol</dt>
                  <dd>{roleText}</dd>
                </div>
                <div>
                  <dt>Kimlik onayı</dt>
                  <dd>
                    <span className={`status ${me.verification === 'approved' ? '' : me.verification === 'rejected' ? 'off' : 'wait'}`}>{VERIFY[me.verification]}</span>
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="skeleton" role="status" aria-label="Yükleniyor" />
            )}
            {me && me.roles.includes('sender') && !me.roles.includes('driver') && (
              <p>
                <Link href="/panel/surucu/basvuru">
                  {me.driverApplication?.status === 'pending' ? 'Sürücü başvurunuz inceleniyor' : 'Sürücü olmak için başvurun'}
                </Link>
              </p>
            )}
          </section>

          <section className="card account-card" aria-labelledby="engel">
            <div className="section-title">
              <h2 id="engel">Engellediklerim</h2>
              <p>{blocks.length} kişi</p>
            </div>
            {blocks.length === 0 ? (
              <p className="empty">Engellediğiniz kimse yok. Bir teklifte “Sorun bildir” bölümünden engelleyebilirsiniz.</p>
            ) : (
              <ul className="rows">
                {blocks.map((b) => (
                  <li key={b.id}>
                    <span className="m-avatar" aria-hidden="true">
                      {b.name.trim()[0]?.toLocaleUpperCase('tr-TR')}
                    </span>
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
            )}
          </section>
        </div>

        {me && <DeletionSection me={me} token={session.token} />}
      </main>
      <Footer compact />
    </>
  );
}
