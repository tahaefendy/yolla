import { useState } from 'react';
import { View } from 'react-native';
import { api, parseNumber, parseWhen, place, when, type Offer, type Trip } from './api';
import { DateTimeInput } from './datetime';
import OfferCard from './OfferCard';
import { Button, Card, CityPicker, cityPoint, Confirm, DetourHelp, Input, styles, T, useAction } from './ui';

interface Props {
  token: string;
  trips: Trip[];
  offers: Offer[];
  realShipments: boolean;
  reload: () => Promise<void>;
}

export default function DriverScreen({ token, trips, offers, realShipments, reload }: Props) {
  const mine = offers.filter((o) => o.side === 'driver');
  const cancel = useAction();
  return (
    <View style={styles.gap}>
      <T title>Gelen teklifler</T>
      {mine.length === 0 && <T muted>Henüz teklif yok.</T>}
      {mine.map((o) => (
        <OfferCard key={o.id} offer={o} token={token} realShipments={realShipments} reload={reload} />
      ))}
      <T title>Yolculuklarım</T>
      {trips.length === 0 && <T muted>Henüz yolculuk eklemediniz.</T>}
      {trips.map((t) => (
        <Card key={t.id}>
          <T>{[t.origin, ...t.stops, t.destination].map(place).join(' → ')}</T>
          <T muted>
            {when(t.departAt)} · {t.capacityKg} kg · {t.capacityLiters} L · en fazla {t.maxDetourKm} km sapma
          </T>
          {t.status === 'active' ? (
            <Confirm
              label="Yolculuğu iptal et"
              effect="Bağlı teklifler kapanır. Geri alınamaz."
              disabled={cancel.busy}
              onConfirm={() =>
                cancel.run(async () => {
                  await api(`/trips/${t.id}/cancel`, {}, token);
                  await reload();
                })
              }
            />
          ) : (
            <T muted>{t.status === 'cancelled' ? 'İptal edildi' : 'Tamamlandı'}</T>
          )}
        </Card>
      ))}
      {cancel.error ? <T error>{cancel.error}</T> : null}
      <NewTrip token={token} reload={reload} />
    </View>
  );
}

function NewTrip({ token, reload }: { token: string; reload: () => Promise<void> }) {
  const empty = () => ({ origin: '', destination: '', stop1: '', stop2: '', depart: '', kg: '', liters: '', detour: '' });
  const [f, setF] = useState(empty);
  const set = (key: keyof ReturnType<typeof empty>) => (value: string) => setF((x) => ({ ...x, [key]: value }));
  const { busy, error, run } = useAction();

  const save = () =>
    run(async () => {
      await api(
        '/trips',
        {
          origin: cityPoint(f.origin, 'Çıkış'),
          destination: cityPoint(f.destination, 'Varış'),
          stops: [f.stop1, f.stop2].filter(Boolean).map((s) => cityPoint(s, 'Durak')),
          departAt: parseWhen(f.depart, 'Çıkış zamanı'),
          capacityKg: parseNumber(f.kg, 'Boş ağırlık'),
          capacityLiters: parseNumber(f.liters, 'Boş hacim'),
          maxDetourKm: parseNumber(f.detour, 'Sapma'),
        },
        token,
      );
      setF(empty());
      await reload();
    });

  return (
    <Card>
      <T title>Yolculuk ekle</T>
      <CityPicker label="Çıkış" value={f.origin} onChange={set('origin')} />
      <CityPicker label="Varış" value={f.destination} onChange={set('destination')} />
      <CityPicker label="1. durak" value={f.stop1} onChange={set('stop1')} optional />
      <CityPicker label="2. durak" value={f.stop2} onChange={set('stop2')} optional />
      <DateTimeInput label="Çıkış zamanı" value={f.depart} onChange={set('depart')} />
      <Input label="Boş ağırlık (kg)" value={f.kg} onChangeText={set('kg')} keyboardType="decimal-pad" />
      <Input label="Boş hacim (litre)" value={f.liters} onChangeText={set('liters')} keyboardType="decimal-pad" />
      <DetourHelp />
      <Input label="En fazla sapma (km)" value={f.detour} onChangeText={set('detour')} keyboardType="decimal-pad" />
      <Button label="Yolculuğu kaydet" disabled={busy} onPress={save} />
      {error ? <T error>{error}</T> : null}
    </Card>
  );
}
