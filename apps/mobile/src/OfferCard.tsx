import { useState } from 'react';
import { Image, View } from 'react-native';
import { TRUST } from '../../../packages/core/src/trust.ts';
import { api, API_URL, formatTL, place, when, type Offer } from './api';
import { RiskWarning, trustText } from './info';
import { takePhoto } from './photo';
import { Button, Card, Chip, Confirm, Input, styles, T, useAction } from './ui';

const STATUS: Record<Offer['status'], string> = {
  pending: 'Sürücü yanıtı bekleniyor',
  accepted: 'Kabul edildi',
  rejected: 'Reddedildi',
  refused_on_sight: 'Sürücü kabulden vazgeçti',
  delivered: 'Teslim edildi',
  cancelled: 'İptal edildi',
};

const ESCROW = { held: 'bloke edildi', paid: 'sürücüye aktarıldı', refunded: 'göndericiye iade edildi' };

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
  const [proof, setProof] = useState<'pickup' | 'delivery' | null>(null);
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const driver = offer.side === 'driver';
  const initiator = offer.initiator ?? 'sender';
  // Sürücü kabul etti, gönderici henüz ödemedi.
  const waiting = offer.status === 'pending' && Boolean(offer.driverAcceptedAt);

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

  const lastMinute = Date.parse(offer.match.pickupAt) - Date.now() < TRUST.lateCancelHours * 3_600_000;
  const withPhoto = (path: 'pickup' | 'deliver', source: 'camera' | 'library') =>
    run(async () => {
      if (path === 'deliver' && !/^\d{6}$/.test(code)) throw new Error('6 haneli teslim kodunu yazın.');
      const data = await takePhoto(source);
      if (!data) return;
      try {
        await api(`/offers/${offer.id}/${path}`, path === 'deliver' ? { code, data } : { data }, token);
      } finally {
        await reload();
      }
    });

  return (
    <Card>
      <T muted>{waiting ? 'Gönderici ödemesi bekleniyor' : offer.status === 'pending' && initiator === 'driver' ? 'Gönderici yanıtı bekleniyor' : STATUS[offer.status]}</T>
      <T title>
        {place(offer.shipment.pickup)} → {place(offer.shipment.dropoff)}
      </T>
      <T>
        {offer.shipment.description} · {offer.shipment.weightKg} kg · {offer.shipment.volumeLiters} L
      </T>
      <T muted>
        Puan {offer.match.score}/100 · sapma {offer.match.detourKm} km · tahmini alım {when(offer.match.pickupAt)}
      </T>
      <T muted>
        Yolculuk: {[offer.trip.origin, ...offer.trip.stops, offer.trip.destination].map(place).join(' → ')}
      </T>
      {offer.escrow ? (
        <T>
          Taşıma ücreti: {formatTL(offer.escrow.amount)} · {ESCROW[offer.escrow.status]}
          {offer.escrow.note ? ` · ${offer.escrow.note}` : ''}
        </T>
      ) : offer.shipment.fee ? (
        <T>Taşıma ücreti: {formatTL(offer.shipment.fee.amount)}</T>
      ) : null}
      {driver && (offer.status === 'pending' || offer.status === 'accepted') ? <RiskWarning text={offer.shipment.description} /> : null}
      <T muted>{trustText(offer.counterpart.trust, !driver)}</T>
      <T>
        {driver ? 'Gönderici' : 'Sürücü'}: {offer.counterpart.name}
        {offer.counterpart.phone ? ` · ${offer.counterpart.phone} · ${offer.counterpart.email}` : ''}
      </T>
      {offer.deliveryCode && offer.status === 'accepted' ? (
        <T>Teslim kodu: {offer.deliveryCode}. Yalnızca alıcıya verin.</T>
      ) : null}
      {driver && offer.status === 'pending' ? (
        <T muted>
          Şimdilik alım ve teslim yeri il / ilçe olarak görünür. Tam adres ve paket fotoğrafı teklif kesinleşince (ücretli
          gönderide göndericinin ödemesinden sonra) açılır.
        </T>
      ) : null}
      {driver && offer.shipment.hasPhoto ? (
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

      {offer.status === 'pending' && (waiting ? true : offer.side !== initiator) && (
        <>
          {driver ? (
            waiting ? null : (
              <Button label="Kabul et" disabled={busy} onPress={() => act('decision', { accept: true })} />
            )
          ) : offer.shipment.fee ? (
            <Confirm
              label={`${waiting ? 'Öde ve onayla' : 'Öde ve kabul et'} (${formatTL(offer.shipment.fee.amount)})`}
              effect={`${formatTL(offer.shipment.fee.amount)} bakiyenizden bloke edilecek.`}
              disabled={busy}
              onConfirm={() => act('decision', { accept: true })}
            />
          ) : (
            <Button label="Kabul et" disabled={busy} onPress={() => act('decision', { accept: true })} />
          )}
          <Button secondary label={waiting ? (driver ? 'Kabulü geri çek' : 'Vazgeç') : 'Reddet'} disabled={busy} onPress={() => act('decision', { accept: false })} />
        </>
      )}
      {(['pickup', 'delivery'] as const).map((kind) =>
        offer.proofs[kind] ? (
          proof === kind ? (
            <Image
              key={kind}
              accessibilityLabel={kind === 'pickup' ? 'Alım fotoğrafı' : 'Teslim fotoğrafı'}
              source={{ uri: `${API_URL}/api/offers/${offer.id}/proofs/${kind}`, headers: { authorization: `Bearer ${token}` } }}
              style={{ width: '100%', height: 220 }}
              resizeMode="contain"
            />
          ) : (
            <Button key={kind} secondary label={kind === 'pickup' ? 'Alım fotoğrafını göster' : 'Teslim fotoğrafını göster'} onPress={() => setProof(kind)} />
          )
        ) : null,
      )}
      {driver && offer.status === 'accepted' && realShipments && !offer.pickedUpAt && (
        <>
          <T muted>Paketi açık halde gördükten sonra fotoğraflayın. Teslim aldıktan sonra iptali yalnızca yönetici yapar.</T>
          <Button label="Fotoğraf çekip teslim al" disabled={busy} onPress={() => withPhoto('pickup', 'camera')} />
          <Button secondary label="Galeriden seçip teslim al" disabled={busy} onPress={() => withPhoto('pickup', 'library')} />
        </>
      )}
      {driver && offer.status === 'accepted' && realShipments && offer.pickedUpAt && (
        <>
          <Input label="Alıcının verdiği teslim kodu" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
          <Button label="Teslim fotoğrafı çekip onayla" disabled={busy} onPress={() => withPhoto('deliver', 'camera')} />
          <Button secondary label="Galeriden seçip onayla" disabled={busy} onPress={() => withPhoto('deliver', 'library')} />
        </>
      )}
      {driver && offer.status === 'accepted' && !offer.pickedUpAt && (
        <Confirm
          label="Paketi görüp reddet"
          effect={
            lastMinute
              ? `Alıma ${TRUST.lateCancelHours} saatten az kaldı: güven puanınız etkilenir. Para kesilmez.`
              : 'Kabul geri alınır; bloke ücret varsa göndericiye döner.'
          }
          disabled={busy}
          onConfirm={() => act('refuse', {})}
        />
      )}
      {offer.theirRating ? (
        <T>
          Size verilen puan: {offer.theirRating.score}/5{offer.theirRating.comment ? ` · ${offer.theirRating.comment}` : ''}
        </T>
      ) : null}
      {offer.myRating ? (
        <T muted>Verdiğiniz puan: {offer.myRating.score}/5</T>
      ) : offer.status === 'delivered' ? (
        <>
          <T>{driver ? 'Göndericiyi' : 'Sürücüyü'} puanlayın (bir kez, değiştirilemez)</T>
          <View style={styles.row}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Chip key={n} label={`${n} ★`} on={score === n} onPress={() => setScore(n)} />
            ))}
          </View>
          <Input label="Yorum (isteğe bağlı)" value={comment} onChangeText={setComment} multiline maxLength={500} autoCapitalize="sentences" />
          <Button
            label="Puanı gönder"
            disabled={busy || !score}
            onPress={() => act('rating', { score, ...(comment.trim() ? { comment: comment.trim() } : {}) })}
          />
        </>
      ) : null}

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
