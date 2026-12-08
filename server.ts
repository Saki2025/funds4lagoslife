import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');

interface StorePackage {
  label: string;
  price_ngn: number;
  description: string;
  sort_order: number;
  popular: boolean;
}

interface StoreQuote {
  quote_id: string;
  username: string;
  package_label: string;
  price_ngn: number;
  created_at: string;
  converted_order_id?: string;
}

interface StoreOrder {
  id: string;
  created_at: string;
  quoted_at: string | null;
  username: string;
  package_label: string;
  price_ngn: number;
  sender_name: string | null;
  transfer_reference: string | null;
  status: 'awaiting_transfer' | 'pending_review' | 'paid' | 'delivered' | 'cancelled' | 'failed';
}

interface StoreSellRequest {
  id: string;
  created_at: string;
  username: string;
  amount_b: number;
  payout_kobo: number;
  bank_name: string;
  account_number: string;
  account_name: string;
  status: 'awaiting_transfer' | 'pending_review' | 'received' | 'paid' | 'cancelled' | 'failed';
  cycle_id: number;
}

interface StorePromoClaim {
  id: string;
  created_at: string;
  claim_day: string;
  drop_no: number;
  username: string;
  status: 'pending' | 'delivered' | 'failed';
}

interface StoreHistoryItem {
  id: string;
  created_at: string;
  category: string;
  reference: string;
  previous_status: string | null;
  new_status: string;
}

interface StoreTicket {
  id: string;
  created_at: string;
  updated_at: string;
  username: string;
  category: string;
  reference: string | null;
  contact: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  admin_reply: string | null;
}

interface StoreData {
  packages: StorePackage[];
  quotes: StoreQuote[];
  orders: StoreOrder[];
  sellRequests: StoreSellRequest[];
  promoClaims: StorePromoClaim[];
  supportTickets: StoreTicket[];
  history: StoreHistoryItem[];
  buyingOpen: boolean;
  buyingTargetB: number;
  buyingCycleId: number;
  adminEmail: string;
  adminPasswordHash: string;
}

const DEFAULT_PACKAGES: StorePackage[] = [
  { label: '1B', price_ngn: 100, description: 'A little boost', sort_order: 1, popular: false },
  { label: '25B', price_ngn: 500, description: 'A good start', sort_order: 2, popular: false },
  { label: '55B', price_ngn: 800, description: 'Room to play', sort_order: 3, popular: false },
  { label: '120B', price_ngn: 1500, description: 'The sweet spot', sort_order: 4, popular: true },
  { label: '200B', price_ngn: 2000, description: 'Big moves', sort_order: 5, popular: false },
  { label: '500B', price_ngn: 3500, description: 'The big one', sort_order: 6, popular: false },
  { label: '1.0T', price_ngn: 6000, description: 'The biggest move', sort_order: 7, popular: false },
];

function hashPassword(pw: string): string {
  return crypto.createHash('sha256').update(`f4l_salt_${pw}`).digest('hex');
}

function createInitialStore(): StoreData {
  const defaultEmail = (process.env.ADMIN_EMAIL || '4funds@admin.com').trim().toLowerCase();
  const defaultPassword = process.env.ADMIN_PASSWORD || '4funds2026';
  return {
    packages: DEFAULT_PACKAGES,
    quotes: [],
    orders: [],
    sellRequests: [],
    promoClaims: [],
    supportTickets: [],
    history: [],
    buyingOpen: true,
    buyingTargetB: 5000,
    buyingCycleId: 1,
    adminEmail: defaultEmail,
    adminPasswordHash: hashPassword(defaultPassword),
  };
}

function readStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const initial = createInitialStore();
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoreData;
    if (!parsed.packages || !parsed.packages.length) {
      parsed.packages = DEFAULT_PACKAGES;
    }
    if (!Array.isArray(parsed.supportTickets)) {
      parsed.supportTickets = [];
    }
    return parsed;
  } catch {
    const initial = createInitialStore();
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
}

function writeStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2));
  fs.renameSync(tmpFile, DATA_FILE);
}

function addHistory(
  store: StoreData,
  category: string,
  reference: string,
  previousStatus: string | null,
  newStatus: string
): void {
  store.history.unshift({
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    category,
    reference,
    previous_status: previousStatus,
    new_status: newStatus,
  });
  if (store.history.length > 500) {
    store.history = store.history.slice(0, 500);
  }
}

// Compute current WAT (UTC+1) daily drop window (9 am and 6 pm WAT)
function getWatParts(now = new Date()) {
  const watMs = now.getTime() + 60 * 60 * 1000;
  const watDate = new Date(watMs);
  const year = watDate.getUTCFullYear();
  const month = watDate.getUTCMonth();
  const day = watDate.getUTCDate();
  const hour = watDate.getUTCHours();
  const claimDay = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hour, claimDay };
}

function getDropAvailability(store: StoreData) {
  const { year, month, day, hour, claimDay } = getWatParts();
  let dropNo = 0;
  let nextDropUtc: Date;

  if (hour >= 18) {
    dropNo = 2;
    nextDropUtc = new Date(Date.UTC(year, month, day + 1, 8, 0, 0)); // 9am WAT = 08:00 UTC next day
  } else if (hour >= 9) {
    dropNo = 1;
    nextDropUtc = new Date(Date.UTC(year, month, day, 17, 0, 0)); // 6pm WAT = 17:00 UTC today
  } else {
    dropNo = 0;
    nextDropUtc = new Date(Date.UTC(year, month, day, 8, 0, 0)); // 9am WAT = 08:00 UTC today
  }

  const taken =
    dropNo === 0
      ? 0
      : store.promoClaims.filter((c) => c.claim_day === claimDay && c.drop_no === dropNo).length;
  const spotsLeft = dropNo === 0 ? 0 : Math.max(0, 5 - taken);

  return {
    drop_no: dropNo,
    spots_left: spotsLeft,
    next_drop: nextDropUtc.toISOString(),
    claim_day: claimDay,
  };
}

// In-memory admin sessions (token -> email & expiry)
const sessions = new Map<string, { email: string; expiresAt: number }>();

function getSessionFromReq(req: express.Request): { email: string } | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return { email: session.email };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME_RE = /^[A-Za-z0-9_.]{2,39}$/;

async function startServer() {
  const app = express();
  app.use(express.json());

  // Packages
  app.get('/api/packages', (_req, res) => {
    const store = readStore();
    const sorted = [...store.packages].sort((a, b) => a.sort_order - b.sort_order);
    res.json(sorted);
  });

  // Create checkout quote
  app.post('/api/quotes', (req, res) => {
    const rawUsername = String(req.body?.username || '').trim().replace(/^@/, '');
    const packageLabel = String(req.body?.package_label || '').trim();

    if (!USERNAME_RE.test(rawUsername)) {
      res.status(400).json({ error: 'INVALID_USERNAME' });
      return;
    }

    const store = readStore();
    const pkg = store.packages.find((p) => p.label === packageLabel);
    if (!pkg) {
      res.status(400).json({ error: 'INVALID_PACKAGE' });
      return;
    }

    const quote: StoreQuote = {
      quote_id: crypto.randomUUID(),
      username: rawUsername,
      package_label: pkg.label,
      price_ngn: pkg.price_ngn,
      created_at: new Date().toISOString(),
    };
    store.quotes.unshift(quote);
    writeStore(store);

    res.status(201).json(quote);
  });

  // Submit quoted order
  app.post('/api/orders', (req, res) => {
    const quoteId = String(req.body?.quote_id || '').trim();
    const senderName = String(req.body?.sender_name || '').trim();
    const transferRef = req.body?.transfer_reference
      ? String(req.body.transfer_reference).trim().slice(0, 100)
      : null;

    if (!UUID_RE.test(quoteId) || senderName.length < 2) {
      res.status(400).json({ error: 'INVALID_ORDER_PAYLOAD' });
      return;
    }

    const store = readStore();
    const quote = store.quotes.find((q) => q.quote_id === quoteId);
    if (!quote) {
      res.status(404).json({ error: 'QUOTE_NOT_FOUND' });
      return;
    }

    if (quote.converted_order_id) {
      res.json({ order_id: quote.converted_order_id });
      return;
    }

    const order: StoreOrder = {
      id: quote.quote_id,
      created_at: new Date().toISOString(),
      quoted_at: quote.created_at,
      username: quote.username,
      package_label: quote.package_label,
      price_ngn: quote.price_ngn,
      sender_name: senderName.slice(0, 100),
      transfer_reference: transferRef || null,
      status: 'pending_review',
    };

    quote.converted_order_id = order.id;
    store.orders.unshift(order);
    addHistory(store, 'order', order.id, 'awaiting_transfer', 'pending_review');
    writeStore(store);

    res.status(201).json({ order_id: order.id });
  });

  // Track order status (public, by full UUID)
  app.get('/api/orders/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!UUID_RE.test(id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }

    const store = readStore();
    const order = store.orders.find((o) => o.id.toLowerCase() === id.toLowerCase());
    if (order) {
      res.json({
        status: order.status,
        package_label: order.package_label,
        price_ngn: order.price_ngn,
      });
      return;
    }

    const quote = store.quotes.find((q) => q.quote_id.toLowerCase() === id.toLowerCase());
    if (quote) {
      res.json({
        status: 'awaiting_transfer',
        package_label: quote.package_label,
        price_ngn: quote.price_ngn,
      });
      return;
    }

    res.status(404).json({ error: 'NOT_FOUND' });
  });

  // Promo availability
  app.get('/api/promo/availability', (_req, res) => {
    const store = readStore();
    const avail = getDropAvailability(store);
    res.json({
      drop_no: avail.drop_no,
      spots_left: avail.spots_left,
      next_drop: avail.next_drop,
    });
  });

  // Claim promo 20M
  app.post('/api/promo/claim', (req, res) => {
    const username = String(req.body?.username || '').trim().replace(/^@/, '');
    if (!USERNAME_RE.test(username)) {
      res.status(400).json({ error: 'INVALID_USERNAME' });
      return;
    }

    const store = readStore();
    const avail = getDropAvailability(store);
    if (avail.drop_no === 0) {
      res.status(409).json({ error: 'DROP_NOT_OPEN' });
      return;
    }
    if (avail.spots_left <= 0) {
      res.status(409).json({ error: 'DROP_FULL' });
      return;
    }

    const already = store.promoClaims.some(
      (c) =>
        c.claim_day === avail.claim_day &&
        c.username.toLowerCase() === username.toLowerCase()
    );
    if (already) {
      res.status(409).json({ error: 'ALREADY_CLAIMED' });
      return;
    }

    const claim: StorePromoClaim = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      claim_day: avail.claim_day,
      drop_no: avail.drop_no,
      username,
      status: 'pending',
    };
    store.promoClaims.unshift(claim);
    addHistory(store, 'promo_claim', claim.id, null, 'pending');
    writeStore(store);

    res.status(201).json({ claim_id: claim.id });
  });

  // Sell availability
  app.get('/api/sell/availability', (_req, res) => {
    const store = readStore();
    res.json({ buying_open: store.buyingOpen });
  });

  // Create sell request
  app.post('/api/sell', (req, res) => {
    const requestId = String(req.body?.request_id || '').trim();
    const username = String(req.body?.username || '').trim().replace(/^@/, '');
    const amountB = Number(req.body?.amount_b);
    const bankName = String(req.body?.bank_name || '').trim();
    const accountNumber = String(req.body?.account_number || '').trim();
    const accountName = String(req.body?.account_name || '').trim();

    if (!UUID_RE.test(requestId) || !USERNAME_RE.test(username)) {
      res.status(400).json({ error: 'INVALID_REQUEST' });
      return;
    }
    if (!Number.isInteger(amountB) || amountB < 300 || amountB > 1_000_000) {
      res.status(400).json({ error: 'INVALID_AMOUNT' });
      return;
    }
    if (!/^[0-9]{10}$/.test(accountNumber) || bankName.length < 2 || accountName.length < 2) {
      res.status(400).json({ error: 'INVALID_BANK' });
      return;
    }

    const store = readStore();
    const existing = store.sellRequests.find((s) => s.id === requestId);
    if (existing) {
      res.json(existing);
      return;
    }
    if (!store.buyingOpen) {
      res.status(409).json({ error: 'BUYING_CLOSED' });
      return;
    }

    const sellReq: StoreSellRequest = {
      id: requestId,
      created_at: new Date().toISOString(),
      username,
      amount_b: amountB,
      payout_kobo: amountB * 250,
      bank_name: bankName.slice(0, 100),
      account_number: accountNumber,
      account_name: accountName.slice(0, 100),
      status: 'awaiting_transfer',
      cycle_id: store.buyingCycleId,
    };

    store.sellRequests.unshift(sellReq);
    addHistory(store, 'sell_request', sellReq.id, null, 'awaiting_transfer');
    writeStore(store);

    res.status(201).json({
      id: sellReq.id,
      status: sellReq.status,
      amount_b: sellReq.amount_b,
      payout_kobo: sellReq.payout_kobo,
    });
  });

  // Get sell request status (public by private reference UUID)
  app.get('/api/sell/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!UUID_RE.test(id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const store = readStore();
    const sellReq = store.sellRequests.find((s) => s.id.toLowerCase() === id.toLowerCase());
    if (!sellReq) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    res.json({
      id: sellReq.id,
      status: sellReq.status,
      amount_b: sellReq.amount_b,
      payout_kobo: sellReq.payout_kobo,
    });
  });

  // Submit sell transfer notice
  app.post('/api/sell/:id/transfer', (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!UUID_RE.test(id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const store = readStore();
    const sellReq = store.sellRequests.find((s) => s.id.toLowerCase() === id.toLowerCase());
    if (!sellReq) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    if (sellReq.status === 'awaiting_transfer') {
      sellReq.status = 'pending_review';
      addHistory(store, 'sell_request', sellReq.id, 'awaiting_transfer', 'pending_review');
      writeStore(store);
    }
    res.json({
      id: sellReq.id,
      status: sellReq.status,
      amount_b: sellReq.amount_b,
      payout_kobo: sellReq.payout_kobo,
    });
  });

  // Admin Auth
  app.post('/api/admin/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const store = readStore();

    if (email !== store.adminEmail || hashPassword(password) !== store.adminPasswordHash) {
      res.status(401).json({ error: 'INVALID_CREDENTIALS' });
      return;
    }

    const token = crypto.randomBytes(32).toString('hex');
    const rememberMe = Boolean(req.body?.rememberMe);
    const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
    sessions.set(token, { email, expiresAt: Date.now() + ttlMs });

    res.json({ token, email });
  });

  app.get('/api/admin/session', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    res.json({ email: session.email });
  });

  app.post('/api/admin/logout', (req, res) => {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith('Bearer ')) {
      sessions.delete(auth.slice(7).trim());
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/password', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'WEAK_PASSWORD' });
      return;
    }
    const store = readStore();
    if (hashPassword(currentPassword) !== store.adminPasswordHash) {
      res.status(403).json({ error: 'WRONG_CURRENT_PASSWORD' });
      return;
    }
    store.adminPasswordHash = hashPassword(newPassword);
    writeStore(store);
    res.json({ ok: true });
  });

  // Admin Orders
  app.get('/api/admin/orders', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const q = String(req.query.q || '').trim().replace(/^@/, '');
    const store = readStore();
    let results = store.orders;

    if (q) {
      if (UUID_RE.test(q)) {
        results = store.orders.filter((o) => o.id.toLowerCase() === q.toLowerCase());
        if (!results.length) {
          const quote = store.quotes.find((qt) => qt.quote_id.toLowerCase() === q.toLowerCase());
          if (quote) {
            res.json([
              {
                id: quote.quote_id,
                created_at: quote.created_at,
                quoted_at: quote.created_at,
                username: quote.username,
                package_label: quote.package_label,
                price_ngn: quote.price_ngn,
                sender_name: null,
                transfer_reference: null,
                status: 'awaiting_transfer',
                quoteOnly: true,
              },
            ]);
            return;
          }
        }
      } else {
        const lower = q.toLowerCase();
        results = store.orders.filter((o) => o.username.toLowerCase().includes(lower));
      }
    }

    res.json(results.slice(0, 500));
  });

  app.patch('/api/admin/orders/:id', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const status = String(req.body?.status || '').trim() as StoreOrder['status'];
    const allowed: StoreOrder['status'][] = ['pending_review', 'paid', 'delivered', 'cancelled', 'failed'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'INVALID_STATUS' });
      return;
    }
    const store = readStore();
    const order = store.orders.find((o) => o.id === id);
    if (!order) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    const prev = order.status;
    order.status = status;
    addHistory(store, 'order', order.id, prev, status);
    writeStore(store);
    res.json({ id: order.id, status: order.status });
  });

  // Admin Packages
  app.patch('/api/admin/packages/:label', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const label = String(req.params.label || '').trim();
    const price = Number(req.body?.price_ngn);
    if (!Number.isInteger(price) || price < 1 || price > 10_000_000) {
      res.status(400).json({ error: 'INVALID_PRICE' });
      return;
    }
    const store = readStore();
    const pkg = store.packages.find((p) => p.label === label);
    if (!pkg) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    pkg.price_ngn = price;
    writeStore(store);
    res.json(pkg);
  });

  // Admin Sell Desk
  app.get('/api/admin/sell', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const store = readStore();
    const confirmedB = store.sellRequests
      .filter(
        (s) =>
          s.cycle_id === store.buyingCycleId &&
          (s.status === 'received' || s.status === 'paid')
      )
      .reduce((sum, s) => sum + s.amount_b, 0);

    res.json({
      requests: store.sellRequests.slice(0, 500),
      target: {
        buying_open: store.buyingOpen,
        target_b: store.buyingTargetB,
        confirmed_b: confirmedB,
      },
    });
  });

  app.post('/api/admin/sell/availability', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const open = Boolean(req.body?.open);
    const store = readStore();
    store.buyingOpen = open;
    writeStore(store);
    res.json({ buying_open: store.buyingOpen });
  });

  app.post('/api/admin/sell/target', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const targetB = Number(req.body?.target_b);
    const newCycle = Boolean(req.body?.new_cycle);
    if (!Number.isSafeInteger(targetB) || targetB < 300 || targetB > 1_000_000_000) {
      res.status(400).json({ error: 'INVALID_TARGET' });
      return;
    }
    const store = readStore();
    store.buyingTargetB = targetB;
    if (newCycle) {
      store.buyingCycleId += 1;
      store.buyingOpen = false;
    }
    writeStore(store);

    const confirmedB = store.sellRequests
      .filter(
        (s) =>
          s.cycle_id === store.buyingCycleId &&
          (s.status === 'received' || s.status === 'paid')
      )
      .reduce((sum, s) => sum + s.amount_b, 0);

    res.json({
      buying_open: store.buyingOpen,
      target_b: store.buyingTargetB,
      confirmed_b: confirmedB,
    });
  });

  app.patch('/api/admin/sell/:id', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const status = String(req.body?.status || '').trim() as StoreSellRequest['status'];
    const allowed: StoreSellRequest['status'][] = ['received', 'paid', 'cancelled', 'failed'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'INVALID_STATUS' });
      return;
    }
    const store = readStore();
    const sellReq = store.sellRequests.find((s) => s.id === id);
    if (!sellReq) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    const prev = sellReq.status;
    sellReq.status = status;
    addHistory(store, 'sell_request', sellReq.id, prev, status);
    writeStore(store);
    res.json({ id: sellReq.id, status: sellReq.status });
  });

  // Admin Promo & History
  app.get('/api/admin/promo-history', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const store = readStore();
    res.json({
      claims: store.promoClaims.slice(0, 100),
      history: store.history.slice(0, 200),
    });
  });

  app.patch('/api/admin/promo/:id', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const status = String(req.body?.status || '').trim() as StorePromoClaim['status'];
    if (status !== 'delivered' && status !== 'failed') {
      res.status(400).json({ error: 'INVALID_STATUS' });
      return;
    }
    const store = readStore();
    const claim = store.promoClaims.find((c) => c.id === id);
    if (!claim) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    const prev = claim.status;
    claim.status = status;
    addHistory(store, 'promo_claim', claim.id, prev, status);
    writeStore(store);
    res.json({ id: claim.id, status: claim.status });
  });

  // Public Support Tickets
  app.post('/api/tickets', (req, res) => {
    const username = String(req.body?.username || '').trim().replace(/^@/, '');
    const category = String(req.body?.category || '').trim().slice(0, 50) || 'Other';
    const reference = req.body?.reference
      ? String(req.body.reference).trim().slice(0, 100)
      : null;
    const contact = String(req.body?.contact || '').trim().slice(0, 120);
    const message = String(req.body?.message || '').trim().slice(0, 1500);

    if (!USERNAME_RE.test(username)) {
      res.status(400).json({ error: 'INVALID_USERNAME' });
      return;
    }
    if (contact.length < 3) {
      res.status(400).json({ error: 'INVALID_CONTACT' });
      return;
    }
    if (message.length < 5) {
      res.status(400).json({ error: 'INVALID_MESSAGE' });
      return;
    }

    const now = new Date().toISOString();
    const ticket: StoreTicket = {
      id: crypto.randomUUID(),
      created_at: now,
      updated_at: now,
      username,
      category,
      reference: reference || null,
      contact,
      message,
      status: 'open',
      admin_reply: null,
    };

    const store = readStore();
    store.supportTickets.unshift(ticket);
    addHistory(store, 'support_ticket', ticket.id, null, 'open');
    writeStore(store);

    res.status(201).json(ticket);
  });

  app.get('/api/tickets/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!UUID_RE.test(id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const store = readStore();
    const ticket = store.supportTickets.find((t) => t.id.toLowerCase() === id.toLowerCase());
    if (!ticket) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    res.json({
      id: ticket.id,
      created_at: ticket.created_at,
      updated_at: ticket.updated_at,
      username: ticket.username,
      category: ticket.category,
      reference: ticket.reference,
      message: ticket.message,
      status: ticket.status,
      admin_reply: ticket.admin_reply,
    });
  });

  // Admin Support Tickets
  app.get('/api/admin/tickets', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const store = readStore();
    res.json(store.supportTickets.slice(0, 500));
  });

  app.patch('/api/admin/tickets/:id', (req, res) => {
    const session = getSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const status = String(req.body?.status || '').trim() as StoreTicket['status'];
    const allowed: StoreTicket['status'][] = ['open', 'in_progress', 'resolved', 'closed'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'INVALID_STATUS' });
      return;
    }
    const hasReply = req.body?.admin_reply !== undefined;
    const reply = hasReply
      ? String(req.body.admin_reply || '').trim().slice(0, 1500) || null
      : undefined;

    const store = readStore();
    const ticket = store.supportTickets.find((t) => t.id === id);
    if (!ticket) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    const prev = ticket.status;
    ticket.status = status;
    if (reply !== undefined) {
      ticket.admin_reply = reply;
    }
    ticket.updated_at = new Date().toISOString();
    if (prev !== status) {
      addHistory(store, 'support_ticket', ticket.id, prev, status);
    }
    writeStore(store);
    res.json(ticket);
  });

  const CANONICAL_SITE_URL = 'https://funds4lagoslife.ai.studio';

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /api/',
        '',
        `Sitemap: ${CANONICAL_SITE_URL}/sitemap.xml`,
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${CANONICAL_SITE_URL}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_URL}/refund-policy</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
</urlset>`;
    res.type('application/xml').send(xml);
  });

  // Vite dev middleware vs static production serving
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Funds4LagosLife server listening on http://localhost:${PORT}`);
  });
}

startServer();
