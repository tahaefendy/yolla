import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api, when, type Notice, type Session } from './api';
import { Button, Card, Confirm, Input, styles, T, useAction } from './ui';

interface Block {
  id: string;
  name: string;
}

interface Deletion {
  status: 'pending' | 'withdrawn' | 'approved' | 'rejected';
  dueAt: string;
  review?: { note: string };
}

export default function AccountScreen({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [password, setPassword] = useState('');
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const { busy, error, run } = useAction();
  const [notices, setNotices] = useState<Notice[]>([]);
  const load = async () => {
    setDeletion((await api<{ request: Deletion | null }>('/account/deletion', undefined, session.token)).request);
    setBlocks(await api<Block[]>('/blocks', undefined, session.token));
    setNotices((await api<{ items: Notice[] }>('/notifications', undefined, session.token)).items);
  };

  useEffect(() => {
    run(load);
  }, []);

  return (
    <View style={styles.gap}>
      <Card>
        <T title>{session.user.name}</T>
        <T muted>{session.user.email}</T>
        <Button secondary label="Çıkış" onPress={onLogout} />
      </Card>
      <T title>Bildirimlerim</T>
      {notices.length === 0 && <T muted>Henüz bildirim yok.</T>}
      {notices.some((n) => !n.read) && (
        <Button
          secondary
          label="Tümünü okundu say"
          disabled={busy}
          onPress={() => run(async () => setNotices((await api<{ items: Notice[] }>('/notifications/read', {}, session.token)).items))}
        />
      )}
      {notices.slice(0, 20).map((n) => (
        <Card key={n.id}>
          <T>{n.read ? n.title : `Yeni: ${n.title}`}</T>
          <T muted>
            {n.text} · {when(n.at)}
          </T>
        </Card>
      ))}
      <T title>Engellediklerim</T>
      {blocks.length === 0 && <T muted>Engellediğiniz kimse yok.</T>}
      {blocks.map((b) => (
        <Card key={b.id}>
          <T>{b.name}</T>
          <Button
            secondary
            label="Engeli kaldır"
            disabled={busy}
            onPress={() =>
              run(async () => {
                await api(`/blocks/${b.id}/remove`, {}, session.token);
                await load();
              })
            }
          />
        </Card>
      ))}
      <Card>
        <T title>Hesabımı sil</T>
        <T>
          Talebiniz en geç 7 gün içinde yönetici tarafından sonuçlandırılır. Bakiyeniz, bloke ücretiniz, açık çekiminiz veya süren
          bir taşımanız varken onaylanamaz. Bakiyenizi web sitesindeki Bakiyem sayfasından çekebilirsiniz; silme talebi beklerken
          kalan tutar asgari çekim sınırının altında olsa da tamamı çekilebilir.
        </T>
        {deletion?.status === 'pending' ? (
          <>
            <T muted>Silme talebiniz bekliyor. Son gün: {when(deletion.dueAt)}</T>
            <Button
              secondary
              label="Talebi geri çek"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  await api('/account/deletion/withdraw', {}, session.token);
                  await load();
                })
              }
            />
          </>
        ) : (
          <>
            {deletion?.status === 'rejected' ? <T muted>Önceki talebiniz reddedildi: {deletion.review?.note}</T> : null}
            <Input label="Parolanız" value={password} onChangeText={setPassword} secureTextEntry />
            <Confirm
              label="Silme talebi gönder"
              effect="Onaylanırsa geri alınamaz."
              disabled={busy || !password}
              onConfirm={() =>
                run(async () => {
                  await api('/account/deletion', { password }, session.token);
                  setPassword('');
                  await load();
                })
              }
            />
          </>
        )}
      </Card>
      {error ? <T error>{error}</T> : null}
    </View>
  );
}
