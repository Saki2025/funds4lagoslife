export type OrderStatus =
  | 'awaiting_transfer'
  | 'pending_review'
  | 'paid'
  | 'delivered'
  | 'cancelled'
  | 'failed';

export type SellStatus =
  | 'awaiting_transfer'
  | 'pending_review'
  | 'received'
  | 'paid'
  | 'cancelled'
  | 'failed';

export type PromoStatus = 'pending' | 'delivered' | 'failed';

export interface PackageItem {
  label: string;
  price_ngn: number;
  description: string;
  sort_order: number;
  popular: boolean;
}

export interface CheckoutQuote {
  quote_id: string;
  package_label: string;
  price_ngn: number;
  username: string;
  created_at: string;
}

export interface OrderRecord {
  id: string;
  created_at: string;
  quoted_at: string | null;
  username: string;
  package_label: string;
  price_ngn: number;
  sender_name: string | null;
  transfer_reference: string | null;
  status: OrderStatus;
  quoteOnly?: boolean;
}

export interface SellRequestRecord {
  id: string;
  created_at: string;
  username: string;
  amount_b: number;
  payout_kobo: number;
  bank_name: string;
  account_number: string;
  account_name: string;
  status: SellStatus;
}

export interface PromoAvailability {
  drop_no: number;
  spots_left: number;
  next_drop: string;
  promo_open: boolean;
  promo_force_open: boolean;
  promo_drop1_hour: number;
  promo_drop2_hour: number;
  promo_next_drop_at: string | null;
}

export interface PromoClaimRecord {
  id: string;
  created_at: string;
  claim_day: string;
  drop_no: number;
  username: string;
  status: PromoStatus;
}

export interface SellConfigState {
  buying_open: boolean;
  buying_cycle_id: number;
  rate_ngn_per_1t: number;
  min_amount_b: number;
  recipient_handle: string;
  status_note: string;
  promo_open: boolean;
  promo_force_open: boolean;
  promo_drop1_hour: number;
  promo_drop2_hour: number;
  promo_next_drop_at: string | null;
}

export interface BuyingTargetState {
  buying_open: boolean;
  target_b: number;
  confirmed_b: number;
  buying_cycle_id: number;
  rate_ngn_per_1t: number;
  min_amount_b: number;
  recipient_handle: string;
  status_note: string;
  promo_open: boolean;
  promo_force_open: boolean;
  promo_drop1_hour: number;
  promo_drop2_hour: number;
  promo_next_drop_at: string | null;
}

export interface TransactionHistoryRecord {
  id: string;
  created_at: string;
  category: string;
  reference: string;
  previous_status: string | null;
  new_status: string;
}

export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportTicketRecord {
  id: string;
  created_at: string;
  updated_at: string;
  username: string;
  category: string;
  reference: string | null;
  contact?: string;
  message: string;
  status: TicketStatus;
  admin_reply: string | null;
}

export interface TicketMessageRecord {
  id: string;
  ticket_id: string;
  sender: 'admin' | 'player';
  text: string;
  created_at: string;
}

export type AnnouncementCategory = 'update' | 'promo' | 'rates' | 'alert';

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  active: boolean;
  created_at: string;
  updated_at: string;
}

