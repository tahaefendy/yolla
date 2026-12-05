'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Footer from '../../Footer';
import Header from '../../Header';
import PageHero from '../../PageHero';
import { api, ApiError, readSession, when, writeSession, type Session } from '../../lib/api';
import { useOnNotice } from '../../lib/live';
import {
  ENTRY_KIND,
  formatTL,
  parseTL,
  PAYMENT_STATUS,
  safeRedirect,
  WITHDRAWAL_STATUS,
  type LedgerEntry,
  type Limits,
  type Payment,
  type Provider,
  type WalletSummary,
  type Withdrawal,
} from '../../lib/money';
import { Confirm, ErrorText, Field, formValues, useAction, statusClass } from '../../lib/ui';

interface WalletView extends WalletSummary {
  entries: LedgerEntry[];
  payments: Payment[];
  withdrawals: Withdrawal[];
  limits: Limits;
  provider: Provider | null;
  canWithdraw: boolean;
  /** Bu hesap için şu an geçerli en küçük çekim tutarı, kuruş. */
  minWithdrawal: number;
}

const QUICK = [10_000, 25_000, 50_000, 100_000];

export default function WalletPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [wallet, setWallet] = useState<WalletView | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const { error, run } = useAction();

  useEffect(() => {
    const s = readSession();
    if (!s) return router.replace('/giris');
    setSession(s);
  }, [router]);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      setWallet(await api<WalletView>('/wallet', undefined, session.token));
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      writeSession(null);
      router.replace('/giris');
    }
  }, [session, router]);
  useOnNotice(load);

  // Ödeme sayfasından dönüş: sonuç tarayıcıdan değil, sunucudan sağlayıcıya sorularak işlenir.
  useEffect(() => {
    if (!session) return;
    const id = new URLSearchParams(window.location.search).get('odeme');
    run(async () => {
      if (id && /^[\w-]{1,64}$/.test(id)) {
        window.history.replaceState(null, '', '/panel/bakiye');
        const r = await api<{ payment: Payment }>(`/wallet/topups/${id}/complete`, {}, session.token);
        const p = r.payment;
        setResult(
          p.status === 'succeeded'
            ? { ok: true, text: `${formatTL(p.amount)} bakiyenize eklendi.` }
            : p.status === 'pending'
              ? { ok: false, text: 'Ödeme henüz sonuçlanmadı. Birazdan "Sonucu kontrol et" ile yeniden deneyin.' }
              : { ok: false, text: `Ödeme ${PAYMENT_STATUS[p.status].toLowerCase()}; bakiye yüklenmedi.` },
        );
      }
      await load();
    });
    // run her çizimde yenilenir; yalnızca oturum değişince çalışmalı.
  }, [session, load]);

  if (!session) return null;
  const testMode = wallet?.provider && !wallet.provider.live;

  return (
    <>
      <Header>
        <button className="secondary" onClick={() => run(load)}>
          Yenile
        </button>
      </Header>
      <PageHero
        eyebrow={['Cüzdan', testMode ? 'test modu · gerçek para yok' : undefined]}
        title="Bakiyem"
        description="Bakiye yükleyin, taşıma ücretlerini güvenle ödeyin, kullanılabilir bakiyenizi IBAN'ınıza çekin."
        aside={
          wallet && (
            <div className="hero-figure">
              <span>Kullanılabilir bakiye</span>
              <strong>{formatTL(wallet.available)}</strong>
              {wallet.held + wallet.escrow > 0 && <small>{formatTL(wallet.held + wallet.escrow)} bloke</small>}
            </div>
          )
        }
      />
      <main id="icerik" className="after-hero">
        {testMode && (
          <p className="notice test-mode" role="note">
            <strong>TEST MODU · gerçek para yok.</strong> Ödeme adımı sahte bir onay ekranıdır; kart bilgisi istenmez ve
            hiçbir ödeme kuruluşuna bağlanılmaz. Gerçek ödeme altyapısı (iyzico) henüz bağlı değil.
          </p>
        )}
        {wallet && !wallet.provider && <p className="notice">Bakiye yükleme şu an kapalı.</p>}
        {result && (
          <p className={result.ok ? 'success' : 'notice'} role="status">
            {result.text}
          </p>
        )}
        <ErrorText message={error} />
        {!wallet ? (
          !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
        ) : (
          <>
            <dl className="stats">
              <div>
                <dt>Çekim için bloke</dt>
                <dd>{formatTL(wallet.held)}</dd>
              </div>
              <div>
                <dt>Taşıma ücreti blokesi</dt>
                <dd>{formatTL(wallet.escrow)}</dd>
              </div>
              <div>
                <dt>Sonucu bekleyen yükleme</dt>
                <dd>{formatTL(wallet.pendingTopups)}</dd>
              </div>
            </dl>

            <div className="workspace">
              <div>
                {wallet.provider && <Topup token={session.token} wallet={wallet} />}
                {wallet.canWithdraw && <WithdrawForm token={session.token} wallet={wallet} reload={load} />}
                {session.user.verification !== 'approved' && (
                  <p className="muted">Bakiye yükleme ve çekim için kimliğinizin yönetici tarafından onaylanmış olması gerekir.</p>
                )}
              </div>
              <div>
                {wallet.withdrawals.length > 0 && (
                  <section>
                    <h2>Çekim taleplerim</h2>
                    <ul className="list">
                      {wallet.withdrawals.map((w) => (
                        <li key={w.id} className="card">
                          <p className={statusClass(w.status)}>{WITHDRAWAL_STATUS[w.status]}</p>
                          <h3>{formatTL(w.amount)}</h3>
                          <p className="muted">
                            {when(w.createdAt)} · {w.iban}
                          </p>
                          {w.review?.note && <p>Yönetici notu: {w.review.note}</p>}
                          {w.paid && (
                            <p>
                              Ödendi: {when(w.paid.at)} · açıklama {w.paid.reference}
                            </p>
                          )}
                          {w.status === 'pending' && (
                            <Confirm
                              label="Talebi iptal et"
                              effect="Tutar kullanılabilir bakiyenize geri döner."
                              onConfirm={async () => {
                                await api(`/wallet/withdrawals/${w.id}/cancel`, {}, session.token);
                                await load();
                              }}
                            />
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section>
                  <h2>Hareket geçmişi</h2>
                  {wallet.entries.length === 0 ? (
                    <p className="empty">Henüz hareket yok.</p>
                  ) : (
                    <div className="scroll">
                      <table className="stack">
                        <thead>
                          <tr>
                            <th>Tarih</th>
                            <th>İşlem</th>
                            <th>Açıklama</th>
                            <th className="num">Tutar</th>
                          </tr>
                        </thead>
                        <tbody>
                          {wallet.entries.map((e) => (
                            <tr key={e.id}>
                              <td data-label="Tarih">
                                <span>{when(e.at)}</span>
                              </td>
                              <td data-label="İşlem">
                                <span>{ENTRY_KIND[e.kind]}</span>
                              </td>
                              <td data-label="Açıklama" className="wrap">
                                <span>{e.note ?? '—'}</span>
                              </td>
                              <td data-label="Tutar" className={`num ${e.amount < 0 ? 'minus' : 'plus'}`}>
                                <span>
                                  {e.amount > 0 ? '+' : ''}
                                  {formatTL(e.amount)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {wallet.payments.length > 0 && (
                  <section>
                    <h2>Yükleme denemeleri</h2>
                    <ul className="list">
                      {wallet.payments.map((p) => (
                        <PaymentRow key={p.id} payment={p} token={session.token} reload={load} />
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            </div>
          </>
        )}
      </main>
      <Footer compact />
    </>
  );
}

function Topup({ token, wallet }: { token: string; wallet: WalletView }) {
  const { busy, error, run } = useAction();
  const [amount, setAmount] = useState('');
  const { minTopup, maxTopup, maxBalance } = wallet.limits;

  function submit(e: FormEvent<HTMLFormElement>) {
    const value = formValues(e).get('amount');
    run(async () => {
      const kurus = parseTL(value);
      const r = await api<{ redirectUrl: string }>('/wallet/topups', { amount: kurus }, token);
      // Kart bilgisi bu sitede hiç alınmaz: kullanıcı ödeme sağlayıcısının sayfasına gider.
      window.location.assign(safeRedirect(r.redirectUrl));
    });
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Bakiye yükle</h2>
      <div className="chips" role="group" aria-label="Hızlı tutar">
        {QUICK.map((q) => (
          <button key={q} type="button" className="secondary" onClick={() => setAmount(String(q / 100))}>
            {formatTL(q)}
          </button>
        ))}
      </div>
      <Field label="Tutar (TL)" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="ör. 250" />
      <p className="muted">
        Tek seferde {formatTL(minTopup)} – {formatTL(maxTopup)}. Bakiye üst sınırı {formatTL(maxBalance)}. Kart bilgisi bu
        sitede istenmez; ödeme sağlayıcısının sayfasına yönlendirilirsiniz.
      </p>
      <button disabled={busy}>{busy ? 'Yönlendiriliyor…' : 'Ödemeye geç'}</button>
      <ErrorText message={error} />
    </form>
  );
}

function WithdrawForm({ token, wallet, reload }: { token: string; wallet: WalletView; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [done, setDone] = useState('');
  const { available, minWithdrawal, limits } = wallet;
  // Silme talebi beklerken asgari tutarın altında kalan bakiyenin yalnızca tamamı çekilir.
  const remainder = minWithdrawal < limits.minWithdrawal;

  function submit(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    run(async () => {
      setDone('');
      const amount = parseTL(f.get('amount'));
      await api('/wallet/withdrawals', { amount, iban: f.get('iban') }, token);
      form.reset();
      setDone(`${formatTL(amount)} için çekim talebiniz alındı; tutar onaylanana kadar bloke edildi.`);
      await reload();
    });
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Para çek</h2>
      <Field
        key={remainder ? available : 'free'}
        label="Tutar (TL)"
        name="amount"
        inputMode="decimal"
        placeholder="ör. 500"
        defaultValue={remainder ? (available / 100).toFixed(2).replace('.', ',') : undefined}
        readOnly={remainder}
      />
      <Field label="IBAN" name="iban" autoComplete="off" placeholder="TR.. .... .... .... .... .... .." maxLength={34} />
      <p className="muted">
        {remainder
          ? `Hesap silme talebiniz beklediği için kalan bakiyenizin tamamını (${formatTL(available)}) çekebilirsiniz.`
          : `En az ${formatTL(limits.minWithdrawal)}, en çok kullanılabilir bakiyeniz (${formatTL(available)}). Bloke tutarlar ve sonucu bekleyen yüklemeler çekilemez.`}{' '}
        IBAN hesap sahibi kimliğinizdeki adla aynı olmalı. Talep yönetici onayından sonra ödenir.
      </p>
      <button disabled={busy || available < minWithdrawal}>Çekim talebi oluştur</button>
      {done && (
        <p className="success" role="status">
          {done}
        </p>
      )}
      <ErrorText message={error} />
    </form>
  );
}

function PaymentRow({ payment: p, token, reload }: { payment: Payment; token: string; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <li className="card bar">
      <span className="grow">
        {formatTL(p.amount)} <span className="muted">· {when(p.createdAt)}</span>
      </span>
      <span className={statusClass(p.status)}>{PAYMENT_STATUS[p.status]}</span>
      {p.status === 'pending' && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api(`/wallet/topups/${p.id}/complete`, {}, token);
              await reload();
            })
          }
        >
          Sonucu kontrol et
        </button>
      )}
      <ErrorText message={error} />
    </li>
  );
}
