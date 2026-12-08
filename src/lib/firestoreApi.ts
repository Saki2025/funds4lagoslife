import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, timestampToIso } from './firebase';
import {
  AnnouncementCategory,
  AnnouncementRecord,
  BuyingTargetState,
  CheckoutQuote,
  OrderRecord,
  OrderStatus,
  PackageItem,
  PromoAvailability,
  PromoClaimRecord,
  PromoStatus,
  SellConfigState,
  SellRequestRecord,
  SellStatus,
  SupportTicketRecord,
  TicketMessageRecord,
  TicketStatus,
  TransactionHistoryRecord,
} from './types';
import { SELL_RECIPIENT_HANDLE, USERNAME_REGEX } from './constants';

export const DEFAULT_PACKAGES: PackageItem[] = [
  { label: '1B', price_ngn: 100, description: 'A little boost', sort_order: 1, popular: false },
  { label: '25B', price_ngn: 500, description: 'A good start', sort_order: 2, popular: false },
  { label: '55B', price_ngn: 800, description: 'Room to play', sort_order: 3, popular: false },
  { label: '120B', price_ngn: 1500, description: 'The sweet spot', sort_order: 4, popular: true },
  { label: '200B', price_ngn: 2000, description: 'Big moves', sort_order: 5, popular: false },
  { label: '500B', price_ngn: 3500, description: 'The big one', sort_order: 6, popular: false },
  { label: '1.0T', price_ngn: 6000, description: 'The biggest move', sort_order: 7, popular: false },
];

export const APPROVED_ADMIN_EMAIL = 'saki42502@gmail.com';

function newUuid(): string {
  return crypto.randomUUID();
}

export function getWatDropWindow(
  now = new Date(),
  cfg?: {
    promo_drop1_hour?: number;
    promo_drop2_hour?: number;
    promo_next_drop_at?: string | null;
  }
) {
  const raw1 =
    cfg?.promo_drop1_hour !== undefined && Number.isInteger(cfg.promo_drop1_hour)
      ? cfg.promo_drop1_hour
      : 9;
  const raw2 =
    cfg?.promo_drop2_hour !== undefined && Number.isInteger(cfg.promo_drop2_hour)
      ? cfg.promo_drop2_hour
      : 18;
  const h1 = Math.max(0, Math.min(23, Math.min(raw1, raw2)));
  const h2 = Math.max(0, Math.min(23, Math.max(raw1, raw2)));

  const watMs = now.getTime() + 60 * 60 * 1000;
  const watDate = new Date(watMs);
  const year = watDate.getUTCFullYear();
  const month = watDate.getUTCMonth();
  const day = watDate.getUTCDate();
  const hour = watDate.getUTCHours();
  const claimDay = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  let dropNo = 0;
  let scheduledNextDropUtc: Date;

  if (h1 === h2) {
    if (hour >= h1) {
      dropNo = 1;
      scheduledNextDropUtc = new Date(Date.UTC(year, month, day + 1, h1 - 1, 0, 0));
    } else {
      dropNo = 0;
      scheduledNextDropUtc = new Date(Date.UTC(year, month, day, h1 - 1, 0, 0));
    }
  } else if (hour >= h2) {
    dropNo = 2;
    scheduledNextDropUtc = new Date(Date.UTC(year, month, day + 1, h1 - 1, 0, 0));
  } else if (hour >= h1) {
    dropNo = 1;
    scheduledNextDropUtc = new Date(Date.UTC(year, month, day, h2 - 1, 0, 0));
  } else {
    dropNo = 0;
    scheduledNextDropUtc = new Date(Date.UTC(year, month, day, h1 - 1, 0, 0));
  }

  const customMs = cfg?.promo_next_drop_at ? Date.parse(cfg.promo_next_drop_at) : NaN;
  const hasFutureCustomDrop = Number.isFinite(customMs) && now.getTime() < customMs;
  const hasReachedCustomDrop = Number.isFinite(customMs) && now.getTime() >= customMs;
  const nextDrop = hasFutureCustomDrop
    ? new Date(customMs).toISOString()
    : scheduledNextDropUtc.toISOString();

  return {
    claimDay,
    dropNo,
    nextDrop,
    h1,
    h2,
    hasFutureCustomDrop,
    hasReachedCustomDrop,
  };
}

// ==========================================
// Storefront Public API (Firestore Direct)
// ==========================================

export async function fetchPackages(): Promise<PackageItem[]> {
  try {
    const q = query(
      collection(db, 'packages'),
      where('sort_order', '>=', 0),
      orderBy('sort_order', 'asc')
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      return DEFAULT_PACKAGES;
    }
    return snap.docs.map((d) => d.data() as PackageItem);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'packages');
  }
}

export async function createCheckoutQuote(
  username: string,
  pack: Pick<PackageItem, 'label' | 'price_ngn'>
): Promise<CheckoutQuote> {
  const quoteId = newUuid();
  const cleanUser = username.trim().replace(/^@/, '').slice(0, 39);
  const quotePath = `quotes/${quoteId}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'quotes', quoteId), {
      quote_id: quoteId,
      username: cleanUser,
      package_label: pack.label,
      price_ngn: pack.price_ngn,
      created_at: serverTimestamp(),
    });
    batch.set(doc(db, 'order_status', quoteId), {
      id: quoteId,
      package_label: pack.label,
      price_ngn: pack.price_ngn,
      status: 'awaiting_transfer',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await batch.commit();

    return {
      quote_id: quoteId,
      package_label: pack.label,
      price_ngn: pack.price_ngn,
      username: cleanUser,
      created_at: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, quotePath);
  }
}

export async function submitOrderPayment(
  quote: CheckoutQuote,
  senderName: string,
  transferRef: string | null
): Promise<string> {
  const orderId = quote.quote_id;
  const cleanSender = senderName.trim().slice(0, 100);
  const cleanRef = transferRef ? transferRef.trim().slice(0, 100) || null : null;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'orders', orderId), {
      id: orderId,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
      quoted_at: quote.created_at.slice(0, 40),
      username: quote.username.trim().replace(/^@/, '').slice(0, 39),
      package_label: quote.package_label,
      price_ngn: quote.price_ngn,
      sender_name: cleanSender,
      transfer_reference: cleanRef,
      status: 'pending_review',
    });
    batch.update(doc(db, 'order_status', orderId), {
      status: 'pending_review',
      updated_at: serverTimestamp(),
    });
    await batch.commit();
    return orderId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
  }
}

export async function trackOrderStatus(orderId: string): Promise<{
  status: OrderStatus;
  package_label: string;
  price_ngn: number;
} | null> {
  const trimmed = orderId.trim().toLowerCase();
  try {
    const snap = await getDoc(doc(db, 'order_status', trimmed));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      status: data.status as OrderStatus,
      package_label: String(data.package_label),
      price_ngn: Number(data.price_ngn),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `order_status/${trimmed}`);
  }
}

function isOfflineFirestoreError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  if (code === 'unavailable') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg === 'CLIENT_OFFLINE' ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline')
  );
}

async function getDocWithRetry(ref: ReturnType<typeof doc>) {
  try {
    return await getDoc(ref);
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      await new Promise((resolve) => setTimeout(resolve, 450));
      return await getDoc(ref);
    }
    throw err;
  }
}

export async function fetchStorefrontConfig(): Promise<SellConfigState> {
  try {
    const snap = await getDocWithRetry(doc(db, 'config', 'storefront'));
    if (!snap.exists()) {
      return {
        buying_open: true,
        buying_cycle_id: 1,
        rate_ngn_per_1t: 2500,
        min_amount_b: 300,
        recipient_handle: SELL_RECIPIENT_HANDLE,
        status_note: '',
        promo_open: true,
        promo_force_open: false,
        promo_drop1_hour: 9,
        promo_drop2_hour: 18,
        promo_next_drop_at: null,
      };
    }
    const data = snap.data();
    return {
      buying_open: Boolean(data.buying_open),
      buying_cycle_id: Number(data.buying_cycle_id || 1),
      rate_ngn_per_1t: Number(data.rate_ngn_per_1t || 2500),
      min_amount_b: Number(data.min_amount_b || 300),
      recipient_handle: String(data.recipient_handle || SELL_RECIPIENT_HANDLE),
      status_note: String(data.status_note || ''),
      promo_open: data.promo_open !== undefined ? Boolean(data.promo_open) : true,
      promo_force_open: Boolean(data.promo_force_open),
      promo_drop1_hour:
        data.promo_drop1_hour !== undefined ? Number(data.promo_drop1_hour) : 9,
      promo_drop2_hour:
        data.promo_drop2_hour !== undefined ? Number(data.promo_drop2_hour) : 18,
      promo_next_drop_at: data.promo_next_drop_at ? timestampToIso(data.promo_next_drop_at) : null,
    };
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      throw new Error('CLIENT_OFFLINE');
    }
    handleFirestoreError(err, OperationType.GET, 'config/storefront');
  }
}

export async function createSellRequest(params: {
  requestId: string;
  username: string;
  amountB: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
}): Promise<Pick<SellRequestRecord, 'id' | 'status' | 'amount_b' | 'payout_kobo'>> {
  const requestId = params.requestId.trim().toLowerCase();
  const cleanUser = params.username.trim().replace(/^@/, '').slice(0, 39);

  try {
    const cfg = await fetchStorefrontConfig();
    if (!cfg.buying_open) {
      throw new Error('BUYING_CLOSED');
    }
    if (params.amountB < cfg.min_amount_b) {
      throw new Error(`MIN_AMOUNT_${cfg.min_amount_b}`);
    }
    const payoutKobo = Math.round((params.amountB * cfg.rate_ngn_per_1t) / 10);

    const batch = writeBatch(db);
    batch.set(doc(db, 'sell_requests', requestId), {
      id: requestId,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
      username: cleanUser,
      amount_b: params.amountB,
      payout_kobo: payoutKobo,
      bank_name: params.bankName.trim().slice(0, 100),
      account_number: params.accountNumber.trim(),
      account_name: params.accountName.trim().slice(0, 100),
      status: 'awaiting_transfer',
      cycle_id: cfg.buying_cycle_id,
    });
    batch.set(doc(db, 'sell_status', requestId), {
      id: requestId,
      amount_b: params.amountB,
      payout_kobo: payoutKobo,
      status: 'awaiting_transfer',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await batch.commit();

    return {
      id: requestId,
      status: 'awaiting_transfer',
      amount_b: params.amountB,
      payout_kobo: payoutKobo,
    };
  } catch (err) {
    if (err instanceof Error && (err.message === 'BUYING_CLOSED' || err.message.startsWith('MIN_AMOUNT_'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `sell_requests/${requestId}`);
  }
}

export async function lookupSellStatus(
  requestId: string
): Promise<Pick<SellRequestRecord, 'id' | 'status' | 'amount_b' | 'payout_kobo'> | null> {
  const trimmed = requestId.trim().toLowerCase();
  try {
    const snap = await getDoc(doc(db, 'sell_status', trimmed));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: String(d.id),
      status: d.status as SellStatus,
      amount_b: Number(d.amount_b),
      payout_kobo: Number(d.payout_kobo),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `sell_status/${trimmed}`);
  }
}

export async function markSellTransferSent(requestId: string): Promise<void> {
  const trimmed = requestId.trim().toLowerCase();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'sell_requests', trimmed), {
      status: 'pending_review',
      updated_at: serverTimestamp(),
    });
    batch.update(doc(db, 'sell_status', trimmed), {
      status: 'pending_review',
      updated_at: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sell_requests/${trimmed}`);
  }
}

export async function fetchPromoAvailability(): Promise<PromoAvailability> {
  let claimDay = getWatDropWindow().claimDay;
  try {
    const cfg = await fetchStorefrontConfig();
    const win = getWatDropWindow(new Date(), cfg);
    claimDay = win.claimDay;
    const snap = await getDocWithRetry(doc(db, 'promo_days', claimDay));

    const isEffectiveOpen = cfg.promo_open || win.hasReachedCustomDrop;
    if (!isEffectiveOpen) {
      return {
        drop_no: 0,
        spots_left: 0,
        next_drop: win.nextDrop,
        promo_open: false,
        promo_force_open: cfg.promo_force_open,
        promo_drop1_hour: win.h1,
        promo_drop2_hour: win.h2,
        promo_next_drop_at: cfg.promo_next_drop_at,
      };
    }

    const effectiveDropNo =
      win.dropNo === 0 && (cfg.promo_force_open || win.hasReachedCustomDrop) ? 1 : win.dropNo;
    if (effectiveDropNo === 0) {
      return {
        drop_no: 0,
        spots_left: 0,
        next_drop: win.nextDrop,
        promo_open: true,
        promo_force_open: false,
        promo_drop1_hour: win.h1,
        promo_drop2_hour: win.h2,
        promo_next_drop_at: cfg.promo_next_drop_at,
      };
    }

    if (!snap.exists()) {
      return {
        drop_no: effectiveDropNo,
        spots_left: 5,
        next_drop: win.nextDrop,
        promo_open: true,
        promo_force_open: cfg.promo_force_open,
        promo_drop1_hour: win.h1,
        promo_drop2_hour: win.h2,
        promo_next_drop_at: cfg.promo_next_drop_at,
      };
    }
    const d = snap.data();
    const taken = Number(effectiveDropNo === 1 ? d.drop1_count : d.drop2_count) || 0;
    return {
      drop_no: effectiveDropNo,
      spots_left: Math.max(0, 5 - taken),
      next_drop: win.nextDrop,
      promo_open: true,
      promo_force_open: cfg.promo_force_open,
      promo_drop1_hour: win.h1,
      promo_drop2_hour: win.h2,
      promo_next_drop_at: cfg.promo_next_drop_at,
    };
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      throw new Error('CLIENT_OFFLINE');
    }
    handleFirestoreError(err, OperationType.GET, `promo_days/${claimDay}`);
  }
}

export async function claimDailyDrop(username: string): Promise<string> {
  const cfg = await fetchStorefrontConfig();
  const win = getWatDropWindow(new Date(), cfg);
  const isEffectiveOpen = cfg.promo_open || win.hasReachedCustomDrop;
  if (!isEffectiveOpen) {
    throw new Error('DROP_CLOSED');
  }
  const effectiveDropNo =
    win.dropNo === 0 && (cfg.promo_force_open || win.hasReachedCustomDrop) ? 1 : win.dropNo;
  if (effectiveDropNo === 0) {
    throw new Error('DROP_NOT_OPEN');
  }
  const claimDay = win.claimDay;

  const cleanUser = username.trim().replace(/^@/, '').slice(0, 39);
  const lockId = `${claimDay}__${cleanUser.toLowerCase()}`;
  const claimId = newUuid();

  try {
    await runTransaction(db, async (tx) => {
      const dayRef = doc(db, 'promo_days', claimDay);
      const daySnap = await tx.get(dayRef);

      let drop1 = 0;
      let drop2 = 0;
      if (daySnap.exists()) {
        const d = daySnap.data();
        drop1 = Number(d.drop1_count) || 0;
        drop2 = Number(d.drop2_count) || 0;
      }

      const currentCount = effectiveDropNo === 1 ? drop1 : drop2;
      if (currentCount >= 5) {
        throw new Error('DROP_FULL');
      }

      if (effectiveDropNo === 1) drop1 += 1;
      else drop2 += 1;

      tx.set(doc(db, 'promo_claims', claimId), {
        id: claimId,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
        claim_day: claimDay,
        drop_no: effectiveDropNo,
        username: cleanUser,
        status: 'pending',
      });

      tx.set(doc(db, 'promo_locks', lockId), {
        claim_day: claimDay,
        claim_id: claimId,
        created_at: serverTimestamp(),
      });

      if (daySnap.exists()) {
        tx.update(dayRef, {
          drop1_count: drop1,
          drop2_count: drop2,
          updated_at: serverTimestamp(),
        });
      } else {
        tx.set(dayRef, {
          claim_day: claimDay,
          drop1_count: drop1,
          drop2_count: drop2,
          updated_at: serverTimestamp(),
        });
      }
    });

    return claimId;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === 'DROP_FULL' || err.message === 'DROP_NOT_OPEN' || err.message === 'DROP_CLOSED')
    ) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('PERMISSION_DENIED') || msg.includes('already exists')) {
      const avail = await fetchPromoAvailability();
      if (!avail.promo_open) {
        throw new Error('DROP_CLOSED');
      }
      if (avail.spots_left <= 0) {
        throw new Error('DROP_FULL');
      }
      throw new Error('ALREADY_CLAIMED');
    }
    handleFirestoreError(err, OperationType.WRITE, `promo_claims/${claimId}`);
  }
}

export async function createSupportTicket(params: {
  username: string;
  category: string;
  reference: string | null;
  contact: string;
  message: string;
}): Promise<SupportTicketRecord> {
  const ticketId = newUuid();
  const cleanUser = params.username.trim().replace(/^@/, '').slice(0, 39);
  const category = params.category.trim().slice(0, 50) || 'Other';
  const reference = params.reference ? params.reference.trim().slice(0, 100) || null : null;
  const contact = params.contact.trim().slice(0, 120);
  const message = params.message.trim().slice(0, 1500);
  const nowIso = new Date().toISOString();

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'support_tickets', ticketId), {
      id: ticketId,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
      username: cleanUser,
      category,
      reference,
      contact,
      message,
      status: 'open',
      admin_reply: null,
    });
    batch.set(doc(db, 'ticket_status', ticketId), {
      id: ticketId,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
      username: cleanUser,
      category,
      reference,
      message,
      status: 'open',
      admin_reply: null,
    });
    await batch.commit();

    return {
      id: ticketId,
      created_at: nowIso,
      updated_at: nowIso,
      username: cleanUser,
      category,
      reference,
      contact,
      message,
      status: 'open',
      admin_reply: null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `support_tickets/${ticketId}`);
  }
}

export async function lookupSupportTicket(ticketId: string): Promise<SupportTicketRecord | null> {
  const trimmed = ticketId.trim().toLowerCase();
  try {
    const snap = await getDoc(doc(db, 'ticket_status', trimmed));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: String(d.id),
      created_at: timestampToIso(d.created_at),
      updated_at: timestampToIso(d.updated_at),
      username: String(d.username),
      category: String(d.category),
      reference: d.reference ? String(d.reference) : null,
      message: String(d.message),
      status: d.status as TicketStatus,
      admin_reply: d.admin_reply ? String(d.admin_reply) : null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `ticket_status/${trimmed}`);
  }
}

export function subscribeTicketMessages(
  ticketId: string,
  onData: (messages: TicketMessageRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const cleanId = ticketId.trim().toLowerCase();
  const q = query(
    collection(db, 'ticket_status', cleanId, 'messages'),
    where('ticket_id', '==', cleanId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: TicketMessageRecord[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id),
            ticket_id: String(d.ticket_id),
            sender: d.sender === 'admin' ? ('admin' as const) : ('player' as const),
            text: String(d.text),
            created_at: timestampToIso(d.created_at),
          };
        })
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      onData(list);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function sendPlayerTicketMessage(ticketId: string, text: string): Promise<void> {
  const cleanId = ticketId.trim().toLowerCase();
  const cleanText = text.trim().slice(0, 1500);
  if (!cleanText) return;
  const msgId = newUuid();
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'ticket_status', cleanId, 'messages', msgId), {
      id: msgId,
      ticket_id: cleanId,
      sender: 'player',
      text: cleanText,
      created_at: serverTimestamp(),
    });
    batch.update(doc(db, 'ticket_status', cleanId), {
      updated_at: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ticket_status/${cleanId}/messages/${msgId}`);
  }
}

// ==========================================
// Admin Desk API (Verified Admin Auth Only)
// ==========================================

export async function checkIsApprovedAdmin(uid: string, email: string | null, emailVerified: boolean): Promise<boolean> {
  if (email && email.toLowerCase() === APPROVED_ADMIN_EMAIL && emailVerified) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

function toBoundedInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function toTimestampOrNull(value: unknown): Timestamp | null {
  if (value instanceof Timestamp) return value;
  if (value && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    const d = (value as { toDate: () => Date }).toDate();
    return Number.isFinite(d.getTime()) ? Timestamp.fromDate(d) : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return Timestamp.fromDate(new Date(ms));
  }
  return null;
}

function sanitizeConfigPayloads(cfg: {
  buying_open?: unknown;
  target_b?: unknown;
  buying_cycle_id?: unknown;
  rate_ngn_per_1t?: unknown;
  min_amount_b?: unknown;
  recipient_handle?: unknown;
  status_note?: unknown;
  promo_open?: unknown;
  promo_force_open?: unknown;
  promo_drop1_hour?: unknown;
  promo_drop2_hour?: unknown;
  promo_next_drop_at?: unknown;
}) {
  const rawRecipient = String(cfg.recipient_handle ?? '')
    .trim()
    .replace(/^@/, '')
    .slice(0, 39);
  const recipientHandle = USERNAME_REGEX.test(rawRecipient)
    ? rawRecipient
    : SELL_RECIPIENT_HANDLE;
  const statusNote = String(cfg.status_note ?? '').trim().slice(0, 200);
  const buyingOpen = cfg.buying_open !== undefined ? Boolean(cfg.buying_open) : true;
  const buyingCycleId = toBoundedInt(cfg.buying_cycle_id, 1, 1, 1_000_000_000);
  const targetB = toBoundedInt(cfg.target_b, 5000, 300, 1_000_000_000);
  const rateNgnPer1t = toBoundedInt(cfg.rate_ngn_per_1t, 2500, 100, 1_000_000);
  const minAmountB = toBoundedInt(cfg.min_amount_b, 300, 1, 100_000);
  const promoOpen = cfg.promo_open !== undefined ? Boolean(cfg.promo_open) : true;
  const promoForceOpen = Boolean(cfg.promo_force_open);
  const promoDrop1Hour = toBoundedInt(cfg.promo_drop1_hour, 9, 0, 23);
  const promoDrop2Hour = toBoundedInt(cfg.promo_drop2_hour, 18, 0, 23);
  const promoNextDropAt = toTimestampOrNull(cfg.promo_next_drop_at);

  const storefrontPayload = {
    buying_open: buyingOpen,
    buying_cycle_id: buyingCycleId,
    rate_ngn_per_1t: rateNgnPer1t,
    min_amount_b: minAmountB,
    recipient_handle: recipientHandle,
    status_note: statusNote,
    promo_open: promoOpen,
    promo_force_open: promoForceOpen,
    promo_drop1_hour: promoDrop1Hour,
    promo_drop2_hour: promoDrop2Hour,
    promo_next_drop_at: promoNextDropAt,
    updated_at: serverTimestamp(),
  };

  const adminTargetPayload = {
    buying_open: buyingOpen,
    target_b: targetB,
    buying_cycle_id: buyingCycleId,
    rate_ngn_per_1t: rateNgnPer1t,
    min_amount_b: minAmountB,
    recipient_handle: recipientHandle,
    status_note: statusNote,
    promo_open: promoOpen,
    promo_force_open: promoForceOpen,
    promo_drop1_hour: promoDrop1Hour,
    promo_drop2_hour: promoDrop2Hour,
    promo_next_drop_at: promoNextDropAt,
    updated_at: serverTimestamp(),
  };

  return { storefrontPayload, adminTargetPayload };
}

export async function ensureAdminSeeded(): Promise<void> {
  try {
    const pkgSnap = await getDocs(collection(db, 'packages'));
    const storefrontSnap = await getDoc(doc(db, 'config', 'storefront'));
    const targetSnap = await getDoc(doc(db, 'config', 'admin_target'));

    const batch = writeBatch(db);
    let dirty = false;

    if (pkgSnap.empty) {
      for (const pack of DEFAULT_PACKAGES) {
        batch.set(doc(db, 'packages', pack.label), pack);
      }
      dirty = true;
    }
    if (!storefrontSnap.exists() || storefrontSnap.data()?.promo_open === undefined) {
      const prev = storefrontSnap.exists() ? storefrontSnap.data() : {};
      const { storefrontPayload } = sanitizeConfigPayloads(prev);
      batch.set(doc(db, 'config', 'storefront'), storefrontPayload);
      dirty = true;
    }
    if (!targetSnap.exists() || targetSnap.data()?.promo_open === undefined) {
      const prev = targetSnap.exists() ? targetSnap.data() : {};
      const { adminTargetPayload } = sanitizeConfigPayloads(prev);
      batch.set(doc(db, 'config', 'admin_target'), adminTargetPayload);
      dirty = true;
    }
    if (dirty) {
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'packages');
  }
}

function docToOrderRecord(d: Record<string, unknown>): OrderRecord {
  return {
    id: String(d.id),
    created_at: timestampToIso(d.created_at),
    quoted_at: d.quoted_at ? timestampToIso(d.quoted_at) : null,
    username: String(d.username),
    package_label: String(d.package_label),
    price_ngn: Number(d.price_ngn),
    sender_name: d.sender_name ? String(d.sender_name) : null,
    transfer_reference: d.transfer_reference ? String(d.transfer_reference) : null,
    status: d.status as OrderStatus,
  };
}

export function adminSubscribeOrders(
  onData: (orders: OrderRecord[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'orders'), orderBy('created_at', 'desc'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((docSnap) => docToOrderRecord(docSnap.data())));
    },
    (error) => {
      onError(error);
    }
  );
}

export async function adminFetchOrdersAndQuotes(searchQuery: string): Promise<OrderRecord[]> {
  const cleanQ = searchQuery.trim().replace(/^@/, '');
  try {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanQ)) {
      const id = cleanQ.toLowerCase();
      const orderSnap = await getDoc(doc(db, 'orders', id));
      if (orderSnap.exists()) {
        return [docToOrderRecord(orderSnap.data())];
      }
      const quoteSnap = await getDoc(doc(db, 'quotes', id));
      if (quoteSnap.exists()) {
        const qt = quoteSnap.data();
        return [
          {
            id: String(qt.quote_id),
            created_at: timestampToIso(qt.created_at),
            quoted_at: timestampToIso(qt.created_at),
            username: String(qt.username),
            package_label: String(qt.package_label),
            price_ngn: Number(qt.price_ngn),
            sender_name: null,
            transfer_reference: null,
            status: 'awaiting_transfer',
            quoteOnly: true,
          },
        ];
      }
      return [];
    }

    const q = query(collection(db, 'orders'), orderBy('created_at', 'desc'), limit(500));
    const snap = await getDocs(q);
    const all = snap.docs.map((d) => docToOrderRecord(d.data()));
    if (!cleanQ) return all;
    const lower = cleanQ.toLowerCase();
    return all.filter((o) => o.username.toLowerCase().includes(lower));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}

export async function adminFetchUnconvertedQuotes(): Promise<OrderRecord[]> {
  try {
    const qQuotes = query(collection(db, 'quotes'), orderBy('created_at', 'desc'), limit(100));
    const [quotesSnap, ordersSnap] = await Promise.all([
      getDocs(qQuotes),
      getDocs(query(collection(db, 'orders'), orderBy('created_at', 'desc'), limit(500))),
    ]);
    const orderIds = new Set(ordersSnap.docs.map((d) => d.id));
    return quotesSnap.docs
      .filter((d) => !orderIds.has(d.id))
      .map((d) => {
        const qt = d.data();
        return {
          id: String(qt.quote_id),
          created_at: timestampToIso(qt.created_at),
          quoted_at: timestampToIso(qt.created_at),
          username: String(qt.username),
          package_label: String(qt.package_label),
          price_ngn: Number(qt.price_ngn),
          sender_name: null,
          transfer_reference: null,
          status: 'awaiting_transfer' as OrderStatus,
          quoteOnly: true,
        };
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'quotes');
  }
}

export async function adminUpdateOrderStatus(
  orderId: string,
  prevStatus: OrderStatus,
  nextStatus: OrderStatus
): Promise<void> {
  const historyId = newUuid();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', orderId), {
      status: nextStatus,
      updated_at: serverTimestamp(),
    });
    batch.update(doc(db, 'order_status', orderId), {
      status: nextStatus,
      updated_at: serverTimestamp(),
    });
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'order',
      reference: orderId,
      previous_status: prevStatus,
      new_status: nextStatus,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function adminUpdatePackagePrice(label: string, priceNgn: number): Promise<void> {
  try {
    await updateDoc(doc(db, 'packages', label), {
      price_ngn: priceNgn,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `packages/${label}`);
  }
}

export async function adminLoadSellDesk(): Promise<{
  requests: SellRequestRecord[];
  target: BuyingTargetState;
}> {
  try {
    const [reqSnap, targetSnap] = await Promise.all([
      getDocs(query(collection(db, 'sell_requests'), orderBy('created_at', 'desc'), limit(500))),
      getDoc(doc(db, 'config', 'admin_target')),
    ]);

    const tData = targetSnap.exists()
      ? targetSnap.data()
      : {
          buying_open: true,
          target_b: 5000,
          buying_cycle_id: 1,
          rate_ngn_per_1t: 2500,
          min_amount_b: 300,
          recipient_handle: SELL_RECIPIENT_HANDLE,
          status_note: '',
        };
    const cycleId = Number(tData.buying_cycle_id || 1);

    let confirmedB = 0;
    const requests: SellRequestRecord[] = reqSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      if (Number(d.cycle_id) === cycleId && (d.status === 'received' || d.status === 'paid')) {
        confirmedB += Number(d.amount_b) || 0;
      }
      return {
        id: String(d.id),
        created_at: timestampToIso(d.created_at),
        username: String(d.username),
        amount_b: Number(d.amount_b),
        payout_kobo: Number(d.payout_kobo),
        bank_name: String(d.bank_name),
        account_number: String(d.account_number),
        account_name: String(d.account_name),
        status: d.status as SellStatus,
      };
    });

    return {
      requests,
      target: {
        buying_open: Boolean(tData.buying_open),
        target_b: Number(tData.target_b || 5000),
        confirmed_b: confirmedB,
        buying_cycle_id: cycleId,
        rate_ngn_per_1t: Number(tData.rate_ngn_per_1t || 2500),
        min_amount_b: Number(tData.min_amount_b || 300),
        recipient_handle: String(tData.recipient_handle || SELL_RECIPIENT_HANDLE),
        status_note: String(tData.status_note || ''),
        promo_open: tData.promo_open !== undefined ? Boolean(tData.promo_open) : true,
        promo_force_open: Boolean(tData.promo_force_open),
        promo_drop1_hour:
          tData.promo_drop1_hour !== undefined ? Number(tData.promo_drop1_hour) : 9,
        promo_drop2_hour:
          tData.promo_drop2_hour !== undefined ? Number(tData.promo_drop2_hour) : 18,
        promo_next_drop_at: tData.promo_next_drop_at
          ? timestampToIso(tData.promo_next_drop_at)
          : null,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'sell_requests');
  }
}

export async function adminSaveSellConfig(
  cfg: Omit<BuyingTargetState, 'confirmed_b'>
): Promise<void> {
  const { storefrontPayload, adminTargetPayload } = sanitizeConfigPayloads(cfg);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'config', 'storefront'), storefrontPayload);
    batch.set(doc(db, 'config', 'admin_target'), adminTargetPayload);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'config/storefront');
  }
}

export async function adminSavePromoConfig(params: {
  promoOpen: boolean;
  promoForceOpen: boolean;
  promoDrop1Hour?: number;
  promoDrop2Hour?: number;
  promoNextDropAt?: string | null;
}): Promise<void> {
  let s: Record<string, unknown> = {};
  let t: Record<string, unknown> = {};
  try {
    const [storefrontSnap, targetSnap] = await Promise.all([
      getDoc(doc(db, 'config', 'storefront')),
      getDoc(doc(db, 'config', 'admin_target')),
    ]);
    s = storefrontSnap.exists() ? storefrontSnap.data() : {};
    t = targetSnap.exists() ? targetSnap.data() : {};
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'config/admin_target');
  }

  const existingNextDrop = t.promo_next_drop_at
    ? timestampToIso(t.promo_next_drop_at)
    : s.promo_next_drop_at
    ? timestampToIso(s.promo_next_drop_at)
    : null;

  await adminSaveSellConfig({
    buying_open:
      t.buying_open !== undefined
        ? Boolean(t.buying_open)
        : s.buying_open !== undefined
        ? Boolean(s.buying_open)
        : true,
    target_b: toBoundedInt(t.target_b, 5000, 300, 1_000_000_000),
    buying_cycle_id: toBoundedInt(t.buying_cycle_id ?? s.buying_cycle_id, 1, 1, 1_000_000_000),
    rate_ngn_per_1t: toBoundedInt(t.rate_ngn_per_1t ?? s.rate_ngn_per_1t, 2500, 100, 1_000_000),
    min_amount_b: toBoundedInt(t.min_amount_b ?? s.min_amount_b, 300, 1, 100_000),
    recipient_handle: String(t.recipient_handle || s.recipient_handle || SELL_RECIPIENT_HANDLE),
    status_note: String(t.status_note ?? s.status_note ?? ''),
    promo_open: params.promoOpen,
    promo_force_open: params.promoForceOpen,
    promo_drop1_hour:
      params.promoDrop1Hour !== undefined
        ? params.promoDrop1Hour
        : toBoundedInt(t.promo_drop1_hour ?? s.promo_drop1_hour, 9, 0, 23),
    promo_drop2_hour:
      params.promoDrop2Hour !== undefined
        ? params.promoDrop2Hour
        : toBoundedInt(t.promo_drop2_hour ?? s.promo_drop2_hour, 18, 0, 23),
    promo_next_drop_at:
      params.promoNextDropAt !== undefined ? params.promoNextDropAt : existingNextDrop,
  });
}

export async function adminResetTodayPromoSpots(): Promise<{
  claimDay: string;
  drop1Count: number;
  drop2Count: number;
}> {
  const { claimDay } = getWatDropWindow();
  try {
    await setDoc(doc(db, 'promo_days', claimDay), {
      claim_day: claimDay,
      drop1_count: 0,
      drop2_count: 0,
      updated_at: serverTimestamp(),
    });
    return { claimDay, drop1Count: 0, drop2Count: 0 };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `promo_days/${claimDay}`);
  }
}

export async function adminSaveTarget(
  targetB: number,
  newCycle: boolean,
  currentState: BuyingTargetState
): Promise<{ buying_open: boolean; buying_cycle_id: number }> {
  const nextCycleId = newCycle ? currentState.buying_cycle_id + 1 : currentState.buying_cycle_id;
  const nextOpen = newCycle ? false : currentState.buying_open;
  try {
    await adminSaveSellConfig({
      buying_open: nextOpen,
      target_b: targetB,
      buying_cycle_id: nextCycleId,
      rate_ngn_per_1t: currentState.rate_ngn_per_1t,
      min_amount_b: currentState.min_amount_b,
      recipient_handle: currentState.recipient_handle,
      status_note: currentState.status_note,
      promo_open: currentState.promo_open,
      promo_force_open: currentState.promo_force_open,
      promo_drop1_hour: currentState.promo_drop1_hour,
      promo_drop2_hour: currentState.promo_drop2_hour,
      promo_next_drop_at: currentState.promo_next_drop_at,
    });
    return { buying_open: nextOpen, buying_cycle_id: nextCycleId };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'config/admin_target');
  }
}

export async function adminDeleteOrder(orderId: string, prevStatus: OrderStatus): Promise<void> {
  const cleanId = orderId.trim().toLowerCase();
  const historyId = newUuid();
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'orders', cleanId));
    batch.delete(doc(db, 'order_status', cleanId));
    batch.delete(doc(db, 'quotes', cleanId));
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'order',
      reference: cleanId,
      previous_status: prevStatus,
      new_status: 'deleted',
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `orders/${cleanId}`);
  }
}

export async function adminDeleteSellRequest(requestId: string, prevStatus: SellStatus): Promise<void> {
  const cleanId = requestId.trim().toLowerCase();
  const historyId = newUuid();
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'sell_requests', cleanId));
    batch.delete(doc(db, 'sell_status', cleanId));
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'sell_request',
      reference: cleanId,
      previous_status: prevStatus,
      new_status: 'deleted',
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `sell_requests/${cleanId}`);
  }
}

export async function adminDeletePromoClaim(claim: PromoClaimRecord): Promise<void> {
  const historyId = newUuid();
  const lockId = `${claim.claim_day}__${claim.username.trim().toLowerCase()}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'promo_claims', claim.id));
    batch.delete(doc(db, 'promo_locks', lockId));
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'promo_claim',
      reference: claim.id,
      previous_status: claim.status,
      new_status: 'deleted',
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `promo_claims/${claim.id}`);
  }
}

export async function adminUpdateSellStatus(
  requestId: string,
  prevStatus: SellStatus,
  nextStatus: SellStatus
): Promise<void> {
  const historyId = newUuid();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'sell_requests', requestId), {
      status: nextStatus,
      updated_at: serverTimestamp(),
    });
    batch.update(doc(db, 'sell_status', requestId), {
      status: nextStatus,
      updated_at: serverTimestamp(),
    });
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'sell_request',
      reference: requestId,
      previous_status: prevStatus,
      new_status: nextStatus,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sell_requests/${requestId}`);
  }
}

export function adminSubscribeTickets(
  onData: (tickets: SupportTicketRecord[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'support_tickets'), orderBy('created_at', 'desc'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id),
            created_at: timestampToIso(d.created_at),
            updated_at: timestampToIso(d.updated_at),
            username: String(d.username),
            category: String(d.category),
            reference: d.reference ? String(d.reference) : null,
            contact: d.contact ? String(d.contact) : '',
            message: String(d.message),
            status: d.status as TicketStatus,
            admin_reply: d.admin_reply ? String(d.admin_reply) : null,
          };
        })
      );
    },
    (error) => {
      onError(error);
    }
  );
}

export async function adminUpdateTicket(
  ticketId: string,
  prevStatus: TicketStatus,
  nextStatus: TicketStatus,
  adminReply: string
): Promise<void> {
  const replyVal = adminReply.trim().slice(0, 1500) || null;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'support_tickets', ticketId), {
      status: nextStatus,
      admin_reply: replyVal,
      updated_at: serverTimestamp(),
    });
    batch.update(doc(db, 'ticket_status', ticketId), {
      status: nextStatus,
      admin_reply: replyVal,
      updated_at: serverTimestamp(),
    });
    if (prevStatus !== nextStatus) {
      const historyId = newUuid();
      batch.set(doc(db, 'history', historyId), {
        id: historyId,
        created_at: serverTimestamp(),
        category: 'support_ticket',
        reference: ticketId,
        previous_status: prevStatus,
        new_status: nextStatus,
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `support_tickets/${ticketId}`);
  }
}

export async function adminSendTicketMessage(params: {
  ticketId: string;
  prevStatus: TicketStatus;
  nextStatus: TicketStatus;
  text: string;
}): Promise<void> {
  const cleanId = params.ticketId.trim().toLowerCase();
  const cleanText = params.text.trim().slice(0, 1500);
  if (!cleanText) return;
  const msgId = newUuid();

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'ticket_status', cleanId, 'messages', msgId), {
      id: msgId,
      ticket_id: cleanId,
      sender: 'admin',
      text: cleanText,
      created_at: serverTimestamp(),
    });
    batch.update(doc(db, 'support_tickets', cleanId), {
      status: params.nextStatus,
      admin_reply: cleanText,
      updated_at: serverTimestamp(),
    });
    batch.update(doc(db, 'ticket_status', cleanId), {
      status: params.nextStatus,
      admin_reply: cleanText,
      updated_at: serverTimestamp(),
    });
    if (params.prevStatus !== params.nextStatus) {
      const historyId = newUuid();
      batch.set(doc(db, 'history', historyId), {
        id: historyId,
        created_at: serverTimestamp(),
        category: 'support_ticket',
        reference: cleanId,
        previous_status: params.prevStatus,
        new_status: params.nextStatus,
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ticket_status/${cleanId}/messages/${msgId}`);
  }
}

export async function adminDeleteSupportTicket(
  ticketId: string,
  prevStatus: TicketStatus
): Promise<void> {
  const cleanId = ticketId.trim().toLowerCase();
  const historyId = newUuid();
  try {
    const msgsSnap = await getDocs(
      query(collection(db, 'ticket_status', cleanId, 'messages'), limit(450))
    );
    const batch = writeBatch(db);
    for (const msgDoc of msgsSnap.docs) {
      batch.delete(msgDoc.ref);
    }
    batch.delete(doc(db, 'support_tickets', cleanId));
    batch.delete(doc(db, 'ticket_status', cleanId));
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'support_ticket',
      reference: cleanId,
      previous_status: prevStatus,
      new_status: 'deleted',
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `support_tickets/${cleanId}`);
  }
}

export async function adminLoadPromoAndHistory(): Promise<{
  claims: PromoClaimRecord[];
  history: TransactionHistoryRecord[];
  promoOpen: boolean;
  promoForceOpen: boolean;
  promoDrop1Hour: number;
  promoDrop2Hour: number;
  promoNextDropAt: string | null;
  todaySpots: { claimDay: string; drop1Count: number; drop2Count: number };
}> {
  try {
    const { claimDay } = getWatDropWindow();
    const [claimsSnap, historySnap, storefrontCfg, daySnap] = await Promise.all([
      getDocs(query(collection(db, 'promo_claims'), orderBy('created_at', 'desc'), limit(100))),
      getDocs(query(collection(db, 'history'), orderBy('created_at', 'desc'), limit(200))),
      fetchStorefrontConfig(),
      getDoc(doc(db, 'promo_days', claimDay)),
    ]);

    const claims: PromoClaimRecord[] = claimsSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id),
        created_at: timestampToIso(d.created_at),
        claim_day: String(d.claim_day),
        drop_no: Number(d.drop_no),
        username: String(d.username),
        status: d.status as PromoStatus,
      };
    });

    const history: TransactionHistoryRecord[] = historySnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id),
        created_at: timestampToIso(d.created_at),
        category: String(d.category),
        reference: String(d.reference),
        previous_status: d.previous_status ? String(d.previous_status) : null,
        new_status: String(d.new_status),
      };
    });

    const dayData = daySnap.exists() ? daySnap.data() : null;

    return {
      claims,
      history,
      promoOpen: storefrontCfg.promo_open,
      promoForceOpen: storefrontCfg.promo_force_open,
      promoDrop1Hour: storefrontCfg.promo_drop1_hour,
      promoDrop2Hour: storefrontCfg.promo_drop2_hour,
      promoNextDropAt: storefrontCfg.promo_next_drop_at,
      todaySpots: {
        claimDay,
        drop1Count: dayData ? Number(dayData.drop1_count || 0) : 0,
        drop2Count: dayData ? Number(dayData.drop2_count || 0) : 0,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'promo_claims');
  }
}

export async function adminUpdatePromoStatus(
  claimId: string,
  prevStatus: PromoStatus,
  nextStatus: 'delivered' | 'failed'
): Promise<void> {
  const historyId = newUuid();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'promo_claims', claimId), {
      status: nextStatus,
      updated_at: serverTimestamp(),
    });
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'promo_claim',
      reference: claimId,
      previous_status: prevStatus,
      new_status: nextStatus,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `promo_claims/${claimId}`);
  }
}

function docToAnnouncementRecord(d: Record<string, unknown>): AnnouncementRecord {
  const cat = String(d.category || 'update');
  const category: AnnouncementCategory =
    cat === 'promo' || cat === 'rates' || cat === 'alert' ? cat : 'update';
  return {
    id: String(d.id),
    title: String(d.title || ''),
    body: String(d.body || ''),
    category,
    active: Boolean(d.active),
    created_at: timestampToIso(d.created_at),
    updated_at: timestampToIso(d.updated_at),
  };
}

export function subscribePublicAnnouncements(
  onData: (items: AnnouncementRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'announcements'),
    where('active', '==', true),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => docToAnnouncementRecord(docSnap.data()))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function adminSubscribeAnnouncements(
  onData: (items: AnnouncementRecord[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'announcements'), orderBy('created_at', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((docSnap) => docToAnnouncementRecord(docSnap.data())));
    },
    (error) => {
      onError(error);
    }
  );
}

export async function adminCreateAnnouncement(params: {
  title: string;
  body: string;
  category: AnnouncementCategory;
}): Promise<AnnouncementRecord> {
  const id = newUuid();
  const historyId = newUuid();
  const title = params.title.trim().slice(0, 100);
  const body = params.body.trim().slice(0, 500);
  const nowIso = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'announcements', id), {
      id,
      title,
      body,
      category: params.category,
      active: true,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'announcement',
      reference: id,
      previous_status: null,
      new_status: 'sent',
    });
    await batch.commit();
    return {
      id,
      title,
      body,
      category: params.category,
      active: true,
      created_at: nowIso,
      updated_at: nowIso,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `announcements/${id}`);
  }
}

export async function adminToggleAnnouncementActive(
  item: AnnouncementRecord
): Promise<void> {
  const nextActive = !item.active;
  const historyId = newUuid();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'announcements', item.id), {
      active: nextActive,
      updated_at: serverTimestamp(),
    });
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'announcement',
      reference: item.id,
      previous_status: item.active ? 'active' : 'hidden',
      new_status: nextActive ? 'active' : 'hidden',
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `announcements/${item.id}`);
  }
}

export async function adminDeleteAnnouncement(item: AnnouncementRecord): Promise<void> {
  const historyId = newUuid();
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'announcements', item.id));
    batch.set(doc(db, 'history', historyId), {
      id: historyId,
      created_at: serverTimestamp(),
      category: 'announcement',
      reference: item.id,
      previous_status: item.active ? 'active' : 'hidden',
      new_status: 'deleted',
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `announcements/${item.id}`);
  }
}

