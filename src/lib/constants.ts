import { OrderStatus, SellStatus } from './types';

export const BANK_NAME = 'KUDA BANK';
export const BANK_ACCOUNT_NAME = 'NDUKAIHE JOSEPH CHIBUIKE';
export const BANK_ACCOUNT_NUMBER = '2079009410';
export const WHATSAPP_NUMBER = '234811523604';
export const SELL_RECIPIENT_HANDLE = 'beauty0000213';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_transfer: 'Waiting for transfer details',
  pending_review: 'Waiting for payment review',
  paid: 'Payment confirmed, waiting for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  failed: 'Failed, contact support',
};

export const ADMIN_ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_transfer: 'Awaiting transfer details',
  pending_review: 'Pending review',
  paid: 'Payment confirmed',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

export const SELL_STATUS_LABELS: Record<SellStatus, string> = {
  awaiting_transfer: 'Waiting for you to send the game funds',
  pending_review: 'Waiting for manual review',
  received: 'Game funds confirmed, payout pending',
  paid: 'Payout marked as sent',
  cancelled: 'Request cancelled, contact support',
  failed: 'Request failed, contact support',
};

export const ADMIN_SELL_STATUS_LABELS: Record<SellStatus, string> = {
  awaiting_transfer: 'Awaiting transfer',
  pending_review: 'Needs review',
  received: 'Payout pending',
  paid: 'Payout sent',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

export const USERNAME_REGEX = /^[A-Za-z0-9_.]{2,39}$/;
export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formatNgn(amount: number): string {
  return `₦${Number(amount).toLocaleString('en-NG')}`;
}

export function formatKobo(kobo: number): string {
  return `₦${(Number(kobo) / 100).toLocaleString('en-NG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function cleanUsername(raw: string): string {
  return raw.trim().replace(/^@/, '');
}

export function buildWhatsAppUrl(message?: string): string {
  if (!message) return `https://wa.me/${WHATSAPP_NUMBER}`;
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}
