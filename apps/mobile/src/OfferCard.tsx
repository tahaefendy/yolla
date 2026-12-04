import { useState } from 'react';
import { Image } from 'react-native';
import { api, API_URL, place, when, type Offer } from './api';
import { Button, Card, Confirm, Input, T, useAction } from './ui';

const STATUS: Record<Offer['status'], string> = {
  pending: 'Sürücü yanıtı bekleniyor',
  accepted: 'Kabul edildi',
  rejected: 'Reddedildi',
  refused_on_sight: 'Sürücü kabulden vazgeçti',
  delivered: 'Teslim edildi',
  cancelled: 'İptal edildi',
};

interface Props {
  offer: Offer;
  token: string;
  realShipments: boolean;
  reload: () => Promise<void>;
}

export default function OfferCard({ offer, token, realShipments, reload }: Props) {
  const { busy, error, run } = useAction();
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [code, setCode] = useState('');
  const [photo, setPhoto] = useState(false);
  const [note, setNote] = useState('');
  const driver = offer.side === 'driver';
  const live = offer.status === 'pending' || offer.status === 'accepted' || offer.status === 'delivered';

  const act = (path: string, body: unknown, done = '') =>
    run(async () => {
      setNote('');
      try {
        await api(`/offers/${offer.id}/${path}`, body, token);
        setNote(done);
      } finally {
        await reload();
      }
    });

  return (
    <Card>
      <T muted>{STATUS[offer.status]}</T>
      <T title>
        {place(offer.shipment.pickup)} → {place(offer.shipment.dropoff)}
      </T>
      <T>
        {offer.shipment.description} · {offer.shipment.weightKg} kg · {offer.shipment.volumeLiters} L
      </T>
      <T muted>
        Puan {offer.match.score}/100 · sapma {offer.match.detourKm} km · tahmini alım {when(offer.match.pickupAt)}
      </T>
      <T>
        {driver ? 'Gönderici' : 'Sürücü'}: {offer.counterpart.name}
        {offer.counterpart.phone ? ` · ${offer.counterpart.phone} · ${offer.counterpart.email}` : ''}
      </T>
      {offer.deliveryCode && offer.status === 'accepted' ? (
        <T>Teslim kodu: {offer.deliveryCode}. Yalnızca alıcıya verin.</T>
      ) : null}
      {driver && offer.shipment.hasPhoto && live ? (
        photo ? (
          <Image
            accessibilityLabel="Gönderi fotoğrafı"
            source={{ uri: `${API_URL}/api/shipments/${offer.shipmentId}/photo`, headers: { authorization: `Bearer ${token}` } }}
            style={{ width: '100%', height: 220 }}
            resizeMode="contain"
          />
        ) : (
          <Button secondary label="Fotoğrafı göster" onPress={() => setPhoto(true)} />
        )
      ) : null}

      {driver && offer.status === 'pending' && (
        <>
          <Button label="Kabul et" disabled={busy} onPress={() => act('decision', { accept: true })} />
          <Button secondary label="Reddet" disabled={busy} onPress={() => act('decision', { accept: false })} />
        </>
      )}
      {driver && offer.status === 'accepted' && (
        <>
          {realShipments && (
            <>
              <Input label="Alıcının verdiği teslim kodu" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
              <Button label="Teslimi onayla" disabled={busy} onPress={() => act('deliver', { code })} />
            </>
          )}
          <Confirm label="Paketi görüp reddet" effect="Kabul geri alınır." disabled={busy} onConfirm={() => act('refuse', {})} />
        </>
      )}

      <Button secondary label={more ? 'Kapat' : 'Sorun bildir veya engelle'} onPress={() => setMore(!more)} />
      {more && (
        <>
          <Input label="Şikayet" value={text} onChangeText={setText} multiline maxLength={2000} autoCapitalize="sentences" />
          <Button
            secondary
            label="Şikayeti gönder"
            disabled={busy || !text.trim()}
            onPress={() =>
              run(async () => {
                await api(`/offers/${offer.id}/complaints`, { text }, token);
                setText('');
                setNote('Şikayetiniz kaydedildi.');
              })
            }
          />
          <Confirm
            label="Bu kişiyi engelle"
            effect="Bu kişiyle yeni eşleşme ve kabul olmaz."
            disabled={busy}
            onConfirm={() => act('block', {}, `${offer.counterpart.name} engellendi.`)}
          />
        </>
      )}
      {note ? <T>{note}</T> : null}
      {error ? <T error>{error}</T> : null}
    </Card>
  );
}
