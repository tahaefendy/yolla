/**
 * Taşıma ücreti blokesi. Teklif kesinleşirken (sürücü teklifini gönderici kabul ettiğinde ya da
 * sürücünün kabul ettiği gönderici teklifini gönderici ödeyip onayladığında) göndericinin
 * bakiyesinden ayrılır; teslim onayında sürücüye geçer; teklif başka şekilde kapanırsa tamamı
 * göndericiye döner (kesinti yok). Para hareketi yalnızca defter satırıdır; ödeme
 * sağlayıcısı sahte olduğu sürece gerçek para yoktur.
 *
 * Her işlev eşzamanlıdır (await yok): durum denetimi ile defter yazımı arasına
 * başka istek giremez; defter ayrıca aynı blokenin ikinci kez kapanmasını reddeder.
 */
import type { Shipment } from '@yolla/core';
import type { Data, Offer } from './store.ts';
import { HttpError } from './validate.ts';
import { tl, type Wallet } from './wallet.ts';

interface Deps {
  db: Data;
  wallet: Wallet;
  /** Ödeme altyapısı bağlıyken veya gerçek gönderi açıkken ücret bloke edilir. */
  required: boolean;
  log: (userId: string | null, action: string, target: string, note?: string) => void;
  inApp: (userId: string, title: string, text: string, ref?: string) => void;
}

export function createEscrow({ db, wallet, required, log, inApp }: Deps) {
  const sides = (offer: Offer) => ({
    senderId: db.shipments.find((s) => s.id === offer.shipmentId)!.senderId,
    driverId: db.trips.find((t) => t.id === offer.tripId)!.driverId,
  });

  /** Bu gönderi kesinleşirken bakiyeden ücret ayrılacak mı. Ücreti olmayan (eski) gönderide bloke yoktur. */
  const needed = (shipment: Shipment) => required && Boolean(shipment.fee);

  const covers = (shipment: Shipment) => !needed(shipment) || wallet.balance(shipment.senderId) >= shipment.fee!.amount;

  /** Kesinleşmeden hemen önce göndericinin işlemiyle çağrılır; yetersiz bakiyede hiçbir şey değişmeden hata verir. */
  function hold(offer: Offer, shipment: Shipment, actorId: string) {
    if (!needed(shipment)) return;
    const { amount } = shipment.fee!;
    if (!covers(shipment)) {
      inApp(shipment.senderId, 'Bakiyeniz yetersiz: ödeme yapılamadı', `Bakiyeniz ${tl(amount)} taşıma ücretine yetmiyor. Bakiye yükleyip yeniden onaylayın.`, offer.id);
      throw new HttpError(409, `Bakiyeniz ${tl(amount)} taşıma ücretine yetmiyor; bakiye yükleyip yeniden deneyin`);
    }
    wallet.post({ userId: shipment.senderId, amount: -amount, kind: 'fee_hold', ref: offer.id, note: 'Taşıma ücreti (bloke)' });
    offer.escrow = { amount, status: 'held', heldAt: new Date().toISOString() };
    log(actorId, 'escrow.hold', offer.id, tl(amount));
    inApp(shipment.senderId, 'Taşıma ücreti bloke edildi', `${tl(amount)} bakiyenizden ayrıldı. Teslim onaylanınca sürücüye geçer.`);
  }

  /** Bloke yoksa veya kapanmışsa hiçbir şey yapmaz. */
  function close(offer: Offer, to: 'paid' | 'refunded', actorId: string, admin?: { note: string }) {
    const escrow = offer.escrow;
    if (escrow?.status !== 'held') return;
    const { senderId, driverId } = sides(offer);
    const paid = to === 'paid';
    wallet.post({
      userId: paid ? driverId : senderId,
      amount: escrow.amount,
      kind: paid ? 'fee_payout' : 'fee_release',
      ref: offer.id,
      note: paid ? 'Taşıma kazancı' : 'Taşıma ücreti iadesi',
      ...(admin ? { byId: actorId } : {}),
    });
    escrow.status = to;
    escrow.closedAt = new Date().toISOString();
    if (admin) Object.assign(escrow, { closedBy: actorId, note: admin.note });
    log(actorId, paid ? 'escrow.payout' : 'escrow.refund', offer.id, admin ? `${tl(escrow.amount)} · ${admin.note}` : tl(escrow.amount));
    if (paid) {
      inApp(driverId, 'Taşıma ücreti bakiyenize geçti', `${tl(escrow.amount)} bakiyenize eklendi.`);
      inApp(senderId, 'Taşıma ücreti sürücüye geçti', `Bloke edilen ${tl(escrow.amount)} sürücüye aktarıldı.`);
    } else {
      inApp(senderId, 'Taşıma ücreti iade edildi', `${tl(escrow.amount)} kesintisiz bakiyenize döndü.`);
      inApp(driverId, 'Taşıma ücreti göndericiye iade edildi', 'Teklif kapandığı için bloke tutar göndericiye döndü.');
    }
  }

  return { required, needed, covers, hold, close };
}
