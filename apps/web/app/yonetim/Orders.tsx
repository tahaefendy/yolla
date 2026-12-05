'use client';

import { useState } from 'react';
import { place, type Shipment, type Trip } from '../lib/api';
import { OfferCard, ShipmentCard, TripCard } from './actions';
import {
  Filters,
  hit,
  OFFER_STATUS,
  SearchBox,
  Select,
  SHIPMENT_STATUS,
  TRIP_STATUS,
  useLimit,
  type OfferView,
  type SectionProps,
} from './common';

const nameIn = ({ data }: SectionProps, id: string) => data.users.find((u) => u.id === id)?.name;

export function Shipments(props: SectionProps) {
  const { data } = props;
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | Shipment['status']>('all');
  const { limit, more } = useLimit(30);
  const all = data.listings.shipments;
  const list = all
    .filter(
      (s) =>
        (status === 'all' || s.status === status) &&
        hit(q, s.description, place(s.pickup), place(s.dropoff), nameIn(props, s.senderId), s.id),
    )
    .sort((a, b) => b.pickupFrom.localeCompare(a.pickupFrom));
  return (
    <section>
      <h2>
        Siparişler / gönderiler ({list.length}/{all.length})
      </h2>
      <Filters>
        <SearchBox label="Açıklama, yer, gönderici veya kimlik" value={q} onChange={setQ} />
        <Select label="Durum" value={status} onChange={setStatus} options={{ all: 'Tümü', ...SHIPMENT_STATUS }} />
      </Filters>
      {!data.overview.realShipments && (
        <p className="muted">Gerçek gönderi kapalı olduğu için teslim işaretlenemez.</p>
      )}
      {list.length === 0 && <p className="empty">Eşleşen sipariş yok.</p>}
      <ul className="list cards">
        {list.slice(0, limit).map((s) => (
          <ShipmentCard
            key={s.id}
            {...props}
            shipment={s}
            offers={data.offers}
            senderName={nameIn(props, s.senderId)}
            realShipments={data.overview.realShipments}
          />
        ))}
      </ul>
      {more(list.length)}
    </section>
  );
}

export function Trips(props: SectionProps) {
  const { data } = props;
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | Trip['status']>('all');
  const { limit, more } = useLimit(30);
  const all = data.listings.trips;
  const list = all
    .filter(
      (t) =>
        (status === 'all' || t.status === status) &&
        hit(q, ...[t.origin, ...t.stops, t.destination].map(place), nameIn(props, t.driverId), t.id),
    )
    .sort((a, b) => b.departAt.localeCompare(a.departAt));
  return (
    <section>
      <h2>
        Yolculuklar ({list.length}/{all.length})
      </h2>
      <Filters>
        <SearchBox label="Yer, sürücü veya kimlik" value={q} onChange={setQ} />
        <Select label="Durum" value={status} onChange={setStatus} options={{ all: 'Tümü', ...TRIP_STATUS }} />
      </Filters>
      {list.length === 0 && <p className="empty">Eşleşen yolculuk yok.</p>}
      <ul className="list cards">
        {list.slice(0, limit).map((t) => (
          <TripCard key={t.id} {...props} trip={t} offers={data.offers} driverName={nameIn(props, t.driverId)} />
        ))}
      </ul>
      {more(list.length)}
    </section>
  );
}

export function Offers(props: SectionProps) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | OfferView['status']>('all');
  const { limit, more } = useLimit(30);
  const all = props.data.offers;
  const list = all.filter(
    (o) =>
      (status === 'all' || o.status === status) &&
      hit(q, o.senderName, o.driverName, o.shipment.description, place(o.shipment.pickup), place(o.shipment.dropoff), o.id),
  );
  return (
    <section>
      <h2>
        Teklifler ({list.length}/{all.length})
      </h2>
      <Filters>
        <SearchBox label="Taraf, açıklama, yer veya kimlik" value={q} onChange={setQ} />
        <Select label="Durum" value={status} onChange={setStatus} options={{ all: 'Tümü', ...OFFER_STATUS }} />
      </Filters>
      {list.length === 0 && <p className="empty">Eşleşen teklif yok.</p>}
      <ul className="list cards">
        {list.slice(0, limit).map((o) => (
          <OfferCard key={o.id} {...props} offer={o} />
        ))}
      </ul>
      {more(list.length)}
    </section>
  );
}
