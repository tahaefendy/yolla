import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { View } from 'react-native';
import { api, parseNumber, parseWhen, place, when, type Offer, type RankedMatch, type Shipment } from './api';
import { DateTimeInput } from './datetime';
import OfferCard from './OfferCard';
import { Button, Card, Chip, CityPicker, cityPoint, Confirm, Input, styles, T, useAction } from './ui';

const STATUS = { open: 'Sürücü aranıyor', matched: 'Eşleşti', delivered: 'Teslim edildi', cancelled: 'İptal' };

interface Props {
  token: string;
  shipments: Shipment[];
  offers: Offer[];
  realShipments: boolean;
  reload: () => Promise<void>;
}

export default function SenderScreen({ token, shipments, offers, realShipments, reload }: Props) {
  const mine = offers.filter((o) => o.side === 'sender');
  return (
    <View style={styles.gap}>
      <T title>Gönderilerim</T>
      {shipments.length === 0 && <T muted>Henüz gönderi eklemediniz.</T>}
      {shipments.map((s) => (
        <ShipmentCard key={s.id} shipment={s} token={token} offers={mine} reload={reload} />
      ))}
      {mine.length > 0 && <T title>Tekliflerim</T>}
      {mine.map((o) => (
        <OfferCard key={o.id} offer={o} token={token} realShipments={realShipments} reload={reload} />
      ))}
      <NewShipment token={token} reload={reload} />
    </View>
  );
}

function NewShipment({ token, reload }: { token: string; reload: () => Promise<void> }) {
  const empty = () => ({
    pickup: '',
    dropoff: '',
    from: '',
    to: '',
    deadline: '',
    weight: '',
    volume: '',
    description: '',
    declared: false,
  });
  const [f, setF] = useState(empty);
  const set = (key: keyof ReturnType<typeof empty>) => (value: string) => setF((x) => ({ ...x, [key]: value }));
  const { busy, error, run } = useAction();

  const save = () =>
    run(async () => {
      if (!f.declared) throw new Error('Yasaklı yük beyanını işaretleyin.');
      await api(
        '/shipments',
        {
          pickup: cityPoint(f.pickup, 'Alım'),
          dropoff: cityPoint(f.dropoff, 'Teslim'),
          pickupFrom: parseWhen(f.from, 'En erken alım'),
          pickupTo: parseWhen(f.to, 'En geç alım'),
          deliverBy: parseWhen(f.deadline, 'Son teslim'),
          weightKg: parseNumber(f.weight, 'Ağırlık'),
          volumeLiters: parseNumber(f.volume, 'Hacim'),
          description: f.description,
          prohibitedDeclaration: true,
        },
        token,
      );
      setF(empty());
      await reload();
    });

  return (
    <Card>
      <T title>Gönderi ekle</T>
      <CityPicker label="Alım" value={f.pickup} onChange={set('pickup')} />
      <CityPicker label="Teslim" value={f.dropoff} onChange={set('dropoff')} />
      <DateTimeInput label="En erken alım" value={f.from} onChange={set('from')} />
      <DateTimeInput label="En geç alım" value={f.to} onChange={set('to')} />
      <DateTimeInput label="Son teslim" value={f.deadline} onChange={set('deadline')} />
      <Input label="Ağırlık (kg)" value={f.weight} onChangeText={set('weight')} keyboardType="decimal-pad" />
      <Input label="Hacim (litre)" value={f.volume} onChangeText={set('volume')} keyboardType="decimal-pad" />
      <Input label="İçerik" value={f.description} onChangeText={set('description')} maxLength={500} autoCapitalize="sentences" />
      <Chip
        label={f.declared ? 'Beyan edildi: yasaklı veya tehlikeli madde yok' : 'Yasaklı veya tehlikeli madde olmadığını beyan et'}
        on={f.declared}
        onPress={() => setF((x) => ({ ...x, declared: !x.declared }))}
      />
      <Button label="Gönderiyi kaydet" disabled={busy} onPress={save} />
      {error ? <T error>{error}</T> : null}
    </Card>
  );
}

function ShipmentCard({ shipment: s, token, offers, reload }: { shipment: Shipment; token: string; offers: Offer[]; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [matches, setMatches] = useState<RankedMatch[] | null>(null);
  const offered = new Set(offers.filter((o) => o.shipmentId === s.id).map((o) => o.tripId));

  const addPhoto = () =>
    run(async () => {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], exif: false });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset) return;
      // Yeniden kodlama boyutu küçültür; sunucu meta veriyi ayrıca temizler.
      const context = ImageManipulator.manipulate(asset.uri);
      if (asset.width > 1280) context.resize({ width: 1280 });
      const image = await context.renderAsync();
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
      await api(`/shipments/${s.id}/photo`, { data: saved.base64 }, token);
      await reload();
    });

  return (
    <Card>
      <T muted>{STATUS[s.status]}</T>
      <T title>
        {place(s.pickup)} → {place(s.dropoff)}
      </T>
      <T>
        {s.description} · {s.weightKg} kg · {s.volumeLiters} L
      </T>
      <T muted>Son teslim {when(s.deliverBy)}</T>
      {s.status === 'open' && (
        <>
          <Button secondary label={s.photoId ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle'} disabled={busy} onPress={addPhoto} />
          <Button
            label="Uygun sürücüleri bul"
            disabled={busy}
            onPress={() => run(async () => setMatches(await api<RankedMatch[]>(`/shipments/${s.id}/matches`, undefined, token)))}
          />
        </>
      )}
      {s.status === 'open' && matches?.length === 0 && <T muted>Şu an uygun yolculuk yok.</T>}
      {s.status === 'open' &&
        matches?.map((m) => (
          <View key={m.tripId} style={styles.gap}>
            <T>
              {m.score}/100 · {m.driverName} · {place(m.trip.origin)} → {place(m.trip.destination)}
            </T>
            <T muted>
              Çıkış {when(m.trip.departAt)} · sapma {m.detourKm} km
            </T>
            <Button
              label={offered.has(m.tripId) ? 'Gönderildi' : 'Teklif gönder'}
              disabled={busy || offered.has(m.tripId)}
              onPress={() =>
                run(async () => {
                  await api(`/shipments/${s.id}/offers`, { tripId: m.tripId }, token);
                  await reload();
                })
              }
            />
          </View>
        ))}
      {(s.status === 'open' || s.status === 'matched') && (
        <Confirm
          label="Gönderiyi iptal et"
          effect="Bağlı teklifler kapanır. Geri alınamaz."
          disabled={busy}
          onConfirm={() =>
            run(async () => {
              await api(`/shipments/${s.id}/cancel`, {}, token);
              await reload();
            })
          }
        />
      )}
      {error ? <T error>{error}</T> : null}
    </Card>
  );
}
