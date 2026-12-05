import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SIZE_CLASSES, sizeClass } from '../../../packages/core/src/pricing.ts';
import { api, formatTL, parseNumber, parseWhen, place, when, type Fee, type Offer, type RankedMatch, type Shipment } from './api';
import { DateTimeInput } from './datetime';
import { RiskWarning, trustText } from './info';
import OfferCard from './OfferCard';
import { takePhoto } from './photo';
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
      <T muted>Paketi sürücüye ne zaman teslim edebilirsiniz ve alıcıya en geç ne zaman ulaşmalı?</T>
      <DateTimeInput label="En erken alım" value={f.from} onChange={set('from')} />
      <DateTimeInput label="En geç alım" value={f.to} onChange={set('to')} />
      <DateTimeInput label="Son teslim" value={f.deadline} onChange={set('deadline')} />
      <T muted>Paket boyutu</T>
      <View style={styles.pairs}>
        {SIZE_CLASSES.map((c) => (
          <View key={c.id} style={styles.pair}>
            <Chip
              label={c.label}
              sub={`${c.example}\n${c.hint}`}
              on={Boolean(Number(f.weight) && Number(f.volume)) && sizeClass(Number(f.weight), Number(f.volume)).id === c.id}
              onPress={() => setF((x) => ({ ...x, weight: String(c.id === 'xlarge' ? 40 : c.maxKg), volume: String(c.id === 'xlarge' ? 200 : c.maxLiters) }))}
            />
          </View>
        ))}
      </View>
      <Input label="Ağırlık (kg)" value={f.weight} onChangeText={set('weight')} keyboardType="decimal-pad" />
      <Input label="Hacim (litre)" value={f.volume} onChangeText={set('volume')} keyboardType="decimal-pad" />
      <Input label="İçerik" value={f.description} onChangeText={set('description')} maxLength={500} autoCapitalize="sentences" />
      <RiskWarning text={f.description} />
      <Quote token={token} pickup={f.pickup} dropoff={f.dropoff} weight={f.weight} volume={f.volume} />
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

/** Kaydetmeden önce sunucunun hesapladığı taşıma ücreti. */
function Quote({ token, pickup, dropoff, weight, volume }: { token: string; pickup: string; dropoff: string; weight: string; volume: string }) {
  const [text, setText] = useState('');
  useEffect(() => {
    setText('');
    const weightKg = Number(weight.replace(',', '.'));
    const volumeLiters = Number(volume.replace(',', '.'));
    if (!pickup || !dropoff || !(weightKg >= 0.1) || !(volumeLiters >= 0.1)) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const fee = await api<Fee>('/quote', { pickup: cityPoint(pickup, 'Alım'), dropoff: cityPoint(dropoff, 'Teslim'), weightKg, volumeLiters }, token);
        if (!cancelled) setText(`Taşıma ücreti: ${formatTL(fee.amount)} (${fee.distanceKm} km). Eşleşmeyi ödeyip onayladığınızda bakiyenizden bloke edilir; bakiyeyi web sitesinden yükleyin.`);
      } catch (e) {
        if (!cancelled) setText(e instanceof Error ? e.message : 'Ücret hesaplanamadı.');
      }
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token, pickup, dropoff, weight, volume]);
  return <T muted>{text || 'Taşıma ücreti güzergâh ve boyut seçilince gösterilir.'}</T>;
}

function ShipmentCard({ shipment: s, token, offers, reload }: { shipment: Shipment; token: string; offers: Offer[]; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [matches, setMatches] = useState<RankedMatch[] | null>(null);
  const offered = new Set(offers.filter((o) => o.shipmentId === s.id).map((o) => o.tripId));

  const addPhoto = () =>
    run(async () => {
      const data = await takePhoto('library');
      if (!data) return;
      await api(`/shipments/${s.id}/photo`, { data }, token);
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
      {s.fee ? <T>Taşıma ücreti: {formatTL(s.fee.amount)}</T> : null}
      {s.status === 'open' ? <RiskWarning text={s.description} /> : null}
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
              {m.score}/100 · {m.driverName} · {[m.trip.origin, ...m.trip.stops, m.trip.destination].map(place).join(' → ')}
            </T>
            <T muted>{trustText(m.driverTrust, true)}</T>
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
