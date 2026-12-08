import React, { useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Bell,
  Check,
  ClipboardList,
  Eye,
  EyeOff,
  LogOut,
  Mail,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  ADMIN_ORDER_STATUS_LABELS,
  ADMIN_SELL_STATUS_LABELS,
  ADMIN_TICKET_STATUS_LABELS,
  cleanUsername,
  formatKobo,
  formatNgn,
  SELL_RECIPIENT_HANDLE,
  USERNAME_REGEX,
} from '../lib/constants';
import { auth, googleProvider, OAUTH_CLIENT_ID } from '../lib/firebase';
import {
  adminCreateAnnouncement,
  adminDeleteAnnouncement,
  adminDeleteOrder,
  adminDeletePromoClaim,
  adminDeleteSellRequest,
  adminDeleteSupportTicket,
  adminFetchOrdersAndQuotes,
  adminFetchUnconvertedQuotes,
  adminLoadPromoAndHistory,
  adminLoadSellDesk,
  adminResetTodayPromoSpots,
  adminSavePromoConfig,
  adminSaveSellConfig,
  adminSaveTarget,
  adminSendTicketMessage,
  adminSubscribeAnnouncements,
  adminSubscribeOrders,
  adminSubscribeTickets,
  adminToggleAnnouncementActive,
  adminUpdateOrderStatus,
  adminUpdatePackagePrice,
  adminUpdatePromoStatus,
  adminUpdateSellStatus,
  adminUpdateTicket,
  checkIsApprovedAdmin,
  ensureAdminSeeded,
  fetchPackages,
  subscribeTicketMessages,
} from '../lib/firestoreApi';
import {
  AnnouncementCategory,
  AnnouncementRecord,
  BuyingTargetState,
  OrderRecord,
  OrderStatus,
  PackageItem,
  PromoClaimRecord,
  SellRequestRecord,
  SellStatus,
  SupportTicketRecord,
  TicketMessageRecord,
  TicketStatus,
  TransactionHistoryRecord,
} from '../lib/types';

function ManagePackPrices() {
  const [packs, setPacks] = useState<PackageItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingLabel, setSavingLabel] = useState('');
  const [confirmLabel, setConfirmLabel] = useState('');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    fetchPackages()
      .then((data) => {
        if (!active) return;
        setPacks(data);
        setDrafts(Object.fromEntries(data.map((p) => [p.label, String(p.price_ngn)])));
      })
      .catch(() => {
        if (active) setErrorMsg('Could not load prices.');
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(pack: PackageItem) {
    const val = Number(drafts[pack.label]);
    setMessage('');
    setErrorMsg('');
    if (!Number.isInteger(val) || val < 1 || val > 10_000_000) {
      setErrorMsg('Enter a whole naira amount between ₦1 and ₦10,000,000.');
      setConfirmLabel('');
      return;
    }

    setConfirmLabel('');
    setSavingLabel(pack.label);
    try {
      await adminUpdatePackagePrice(pack.label, val);
      setSavingLabel('');
      setPacks((prev) =>
        prev.map((p) => (p.label === pack.label ? { ...p, price_ngn: val } : p))
      );
      setMessage(`${pack.label} price updated.`);
    } catch {
      setSavingLabel('');
      setErrorMsg('Could not save the price. Please try again.');
    }
  }

  return (
    <details className="password-settings rates-settings">
      <summary>
        Manage pack prices <span>Edit rates ↓</span>
      </summary>
      <div className="rates-content">
        <p>
          New checkout quotes use these rates. Existing quotes keep the price shown to the buyer.
        </p>
        {errorMsg && (
          <p className="admin-error" role="alert">
            {errorMsg}
          </p>
        )}
        {message && (
          <p className="admin-message" role="status">
            {message}
          </p>
        )}
        <div className="rates-list">
          {packs.map((pack) => {
            const draftVal = drafts[pack.label] ?? '';
            const isChanged = Number(draftVal) !== pack.price_ngn;
            return (
              <div className="rates-row" key={pack.label}>
                <strong>{pack.label}</strong>
                <label>
                  ₦{' '}
                  <input
                    type="number"
                    min="1"
                    max="10000000"
                    step="1"
                    value={draftVal}
                    onChange={(e) => {
                      setDrafts({ ...drafts, [pack.label]: e.target.value });
                      setConfirmLabel('');
                    }}
                    aria-label={`${pack.label} price in naira`}
                  />
                </label>
                {confirmLabel === pack.label ? (
                  <button
                    type="button"
                    disabled={!!savingLabel}
                    onClick={() => handleSave(pack)}
                  >
                    Confirm
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!!savingLabel || !isChanged}
                    onClick={() => setConfirmLabel(pack.label)}
                  >
                    {savingLabel === pack.label ? 'Saving...' : 'Save'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </details>
  );
}

function AdminSellDesk() {
  const [requests, setRequests] = useState<SellRequestRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [buyingOpen, setBuyingOpen] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);
  const [targetError, setTargetError] = useState('');
  const [settingsMessage, setSettingsMessage] = useState('');
  const [targetState, setTargetState] = useState<BuyingTargetState | null>(null);
  const [targetInput, setTargetInput] = useState('5000');
  const [rateInput, setRateInput] = useState('2500');
  const [minInput, setMinInput] = useState('300');
  const [recipientInput, setRecipientInput] = useState(SELL_RECIPIENT_HANDLE);
  const [noteInput, setNoteInput] = useState('');
  const [pendingCycleConfirm, setPendingCycleConfirm] = useState<null | 'save' | 'cycle'>(null);
  const [pendingAction, setPendingAction] = useState<{
    id: string;
    status: SellStatus;
  } | null>(null);
  const [pendingDeleteSellId, setPendingDeleteSellId] = useState<string | null>(null);

  async function loadSellDesk() {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await adminLoadSellDesk();
      setLoading(false);
      setRequests(data.requests);
      setTargetState(data.target);
      setTargetInput(String(data.target.target_b));
      setRateInput(String(data.target.rate_ngn_per_1t));
      setMinInput(String(data.target.min_amount_b));
      setRecipientInput(data.target.recipient_handle || SELL_RECIPIENT_HANDLE);
      setNoteInput(data.target.status_note || '');
      setBuyingOpen(data.target.buying_open);
    } catch {
      setLoading(false);
      setErrorMsg('Could not load sell requests. Try refreshing.');
    }
  }

  useEffect(() => {
    loadSellDesk();
  }, []);

  async function toggleBuying() {
    if (buyingOpen === null || !targetState) return;
    setToggling(true);
    setTargetError('');
    setSettingsMessage('');
    try {
      const nextOpen = !buyingOpen;
      await adminSaveSellConfig({
        buying_open: nextOpen,
        target_b: targetState.target_b,
        buying_cycle_id: targetState.buying_cycle_id,
        rate_ngn_per_1t: targetState.rate_ngn_per_1t,
        min_amount_b: targetState.min_amount_b,
        recipient_handle: targetState.recipient_handle,
        status_note: targetState.status_note,
        promo_open: targetState.promo_open,
        promo_force_open: targetState.promo_force_open,
        promo_drop1_hour: targetState.promo_drop1_hour,
        promo_drop2_hour: targetState.promo_drop2_hour,
        promo_next_drop_at: targetState.promo_next_drop_at,
      });
      setToggling(false);
      setBuyingOpen(nextOpen);
      setTargetState({ ...targetState, buying_open: nextOpen });
      setSettingsMessage(nextOpen ? 'Buying is now open.' : 'Buying is now closed.');
    } catch {
      setToggling(false);
      setTargetError('Could not change buying status. Refresh the page and try again.');
    }
  }

  async function saveBuyingSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!targetState) return;
    setTargetError('');
    setSettingsMessage('');

    const rate = Number(rateInput);
    const minB = Number(minInput);
    const cleanRecipient = cleanUsername(recipientInput);
    const cleanNote = noteInput.trim().slice(0, 200);

    if (!Number.isInteger(rate) || rate < 100 || rate > 1_000_000) {
      setTargetError('Enter a whole buying rate between ₦100 and ₦1,000,000 per 1T.');
      return;
    }
    if (!Number.isInteger(minB) || minB < 1 || minB > 100_000) {
      setTargetError('Enter a minimum sell amount between 1B and 100,000B.');
      return;
    }
    if (!USERNAME_REGEX.test(cleanRecipient)) {
      setTargetError('Enter a valid Lagos Life recipient username.');
      return;
    }

    setToggling(true);
    try {
      await adminSaveSellConfig({
        buying_open: targetState.buying_open,
        target_b: targetState.target_b,
        buying_cycle_id: targetState.buying_cycle_id,
        rate_ngn_per_1t: rate,
        min_amount_b: minB,
        recipient_handle: cleanRecipient,
        status_note: cleanNote,
        promo_open: targetState.promo_open,
        promo_force_open: targetState.promo_force_open,
        promo_drop1_hour: targetState.promo_drop1_hour,
        promo_drop2_hour: targetState.promo_drop2_hour,
        promo_next_drop_at: targetState.promo_next_drop_at,
      });
      setToggling(false);
      setTargetState({
        ...targetState,
        rate_ngn_per_1t: rate,
        min_amount_b: minB,
        recipient_handle: cleanRecipient,
        status_note: cleanNote,
      });
      setRateInput(String(rate));
      setMinInput(String(minB));
      setRecipientInput(cleanRecipient);
      setNoteInput(cleanNote);
      setSettingsMessage('Buying settings saved and live on Sell Desk.');
    } catch {
      setToggling(false);
      setTargetError('Could not save buying settings. Please try again.');
    }
  }

  async function saveTarget(newCycle: boolean) {
    if (!targetState) return;
    const val = Number(targetInput);
    if (!Number.isSafeInteger(val) || val < 300 || val > 1_000_000_000) {
      setTargetError('Enter a whole target between 300B and 1,000,000,000B.');
      setPendingCycleConfirm(null);
      return;
    }

    setPendingCycleConfirm(null);
    setToggling(true);
    setTargetError('');
    setSettingsMessage('');
    try {
      const updated = await adminSaveTarget(val, newCycle, targetState);
      setToggling(false);
      setTargetState({
        ...targetState,
        buying_open: updated.buying_open,
        target_b: val,
        confirmed_b: newCycle ? 0 : targetState.confirmed_b,
        buying_cycle_id: updated.buying_cycle_id,
      });
      setTargetInput(String(val));
      setBuyingOpen(updated.buying_open);
    } catch {
      setToggling(false);
      setTargetError('Could not save buying target.');
    }
  }

  async function updateSellStatus(item: SellRequestRecord, status: SellStatus) {
    setPendingAction(null);
    setLoading(true);
    setErrorMsg('');
    setMessage('');
    try {
      await adminUpdateSellStatus(item.id, item.status, status);
      setLoading(false);
      setRequests((prev) => prev.map((r) => (r.id === item.id ? { ...r, status } : r)));
      setMessage('Sell request updated. No payout is sent automatically.');
      if (status === 'received') await loadSellDesk();
    } catch {
      setLoading(false);
      setErrorMsg('Could not update this request. Refresh and try again.');
    }
  }

  async function deleteSellRequest(item: SellRequestRecord) {
    setPendingDeleteSellId(null);
    setLoading(true);
    setErrorMsg('');
    setMessage('');
    try {
      await adminDeleteSellRequest(item.id, item.status);
      setRequests((prev) => prev.filter((r) => r.id !== item.id));
      setMessage('Sell request deleted.');
      if (item.status === 'received' || item.status === 'paid') {
        await loadSellDesk();
      } else {
        setLoading(false);
      }
    } catch {
      setLoading(false);
      setErrorMsg('Could not delete this sell request. Refresh and try again.');
    }
  }

  const filtered = requests.filter((r) =>
    `${r.username} ${r.id}`.toLowerCase().includes(search.trim().replace(/^@/, '').toLowerCase())
  );

  const actionPrompts: Record<string, string> = {
    received: 'Have you verified the sender and full amount in Lagos Life?',
    paid: 'Have you sent the exact payout to the verified bank account?',
    cancelled: 'Cancel this request? Contact the seller if game funds were sent.',
    failed: 'Mark this request as failed? Contact the seller to resolve it.',
  };

  const previewRate = Number(rateInput) > 0 ? Number(rateInput) : 2500;
  const previewMin = Number(minInput) > 0 ? Number(minInput) : 300;
  const previewMinPayout = formatKobo(Math.round((previewMin * previewRate) / 10));

  return (
    <section className="admin-sells" id="admin-sells">
      <div className="admin-list-head">
        <div>
          <span className="admin-eyebrow">SELL DESK</span>
          <h2>Sell requests</h2>
          <p>Most recent 500 requests. Bank details are only visible to approved admins.</p>
        </div>
        <div className="admin-actions">
          <button type="button" onClick={loadSellDesk} disabled={loading}>
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </div>

      <div className="buying-status-card">
        <div className="buying-control">
          <div>
            <span className="admin-eyebrow">BUYING STATUS</span>
            <strong>
              {buyingOpen === null
                ? 'Status unavailable'
                : buyingOpen
                ? 'Buying is open'
                : 'Buying is closed'}
            </strong>
            <p>
              {buyingOpen === null
                ? 'Refresh the page to check the current status.'
                : buyingOpen
                ? 'New sellers can submit requests.'
                : 'New sellers see that we are done buying today.'}{' '}
              Existing requests can still be reviewed.
            </p>
          </div>
          <button
            type="button"
            className="buying-switch"
            role="switch"
            aria-checked={buyingOpen === true}
            aria-label="Accept new sell requests"
            disabled={buyingOpen === null || toggling}
            onClick={toggleBuying}
          >
            <span className="buying-switch-knob" />
          </button>
        </div>

        <form className="buying-settings-form" onSubmit={saveBuyingSettings}>
          <div className="buying-settings-grid">
            <label>
              Buying rate (₦ per 1T / 1,000B)
              <input
                type="number"
                min="100"
                max="1000000"
                step="1"
                required
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
              />
            </label>
            <label>
              Minimum sell amount (B)
              <input
                type="number"
                min="1"
                max="100000"
                step="1"
                required
                value={minInput}
                onChange={(e) => setMinInput(e.target.value)}
              />
            </label>
            <label>
              Receive game funds account (@)
              <input
                type="text"
                maxLength={40}
                required
                value={recipientInput}
                onChange={(e) => setRecipientInput(e.target.value)}
                placeholder="beauty0000213"
              />
            </label>
          </div>

          <label className="buying-settings-note-label">
            Status message shown on Sell Desk (optional)
            <input
              type="text"
              maxLength={200}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="e.g. Fast payouts active until 10pm WAT"
            />
          </label>

          <div className="buying-settings-footer">
            <small>
              Preview: Min {previewMin.toLocaleString('en-NG')}B gets {previewMinPayout} · Sending to{' '}
              @{cleanUsername(recipientInput) || SELL_RECIPIENT_HANDLE}
            </small>
            <button
              type="submit"
              className="admin-save-ticket"
              disabled={toggling || !targetState}
            >
              {toggling ? 'Saving...' : 'Save buying settings'}
            </button>
          </div>
        </form>
      </div>

      {targetError && (
        <p className="admin-error" role="alert">
          {targetError}
        </p>
      )}
      {settingsMessage && (
        <p className="admin-message" role="status">
          {settingsMessage}
        </p>
      )}

      <div className="buying-target">
        <strong>Buying target</strong>
        <p>
          {targetState
            ? `${Number(targetState.confirmed_b).toLocaleString('en-NG')}B confirmed of ${Number(
                targetState.target_b
              ).toLocaleString('en-NG')}B target`
            : 'Loading target...'}
        </p>
        <label>
          Target in billions (B)
          <input
            type="number"
            min="300"
            max="1000000000"
            step="1"
            value={targetInput}
            onChange={(e) => setTargetInput(e.target.value)}
          />
        </label>
        <div className="sell-admin-actions">
          <button
            type="button"
            disabled={toggling || !targetState}
            onClick={() => setPendingCycleConfirm('save')}
          >
            Save target
          </button>
          <button
            type="button"
            disabled={toggling || !targetState}
            onClick={() => setPendingCycleConfirm('cycle')}
          >
            Start new cycle
          </button>
        </div>

        {pendingCycleConfirm && (
          <div className="inline-confirm">
            <p>
              {pendingCycleConfirm === 'cycle'
                ? 'Start a new buying cycle? The confirmed total resets to zero and buying stays closed until you reopen it.'
                : 'Change the buying target? Existing confirmed transfers remain counted.'}
            </p>
            <div className="inline-confirm-actions">
              <button
                type="button"
                className="confirm-yes"
                onClick={() => saveTarget(pendingCycleConfirm === 'cycle')}
              >
                Confirm
              </button>
              <button type="button" onClick={() => setPendingCycleConfirm(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <small>
          Only confirmed receipts count. Pending requests do not reserve space and can exceed the
          target.
        </small>
      </div>

      <div className="admin-warning">
        <strong>Verify before paying.</strong> Check the full game transfer and sender in Lagos
        Life, then confirm the bank account before sending naira. Neither action is automatic.
      </div>

      <label className="sell-admin-search">
        Search username or reference
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Username or sell reference"
        />
      </label>

      {errorMsg && (
        <p className="admin-error" role="alert">
          {errorMsg}
        </p>
      )}
      {message && (
        <p className="admin-message" role="status">
          {message}
        </p>
      )}

      <div className="admin-orders">
        {filtered.length ? (
          filtered.map((item) => (
            <article className="admin-order" key={item.id}>
              <div className="admin-order-top">
                <div>
                  <span className="order-date">
                    {new Date(item.created_at).toLocaleString('en-NG', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'Africa/Lagos',
                    })}{' '}
                    WAT
                  </span>
                  <h3>@{item.username}</h3>
                </div>
                <span className="sell-admin-status">{ADMIN_SELL_STATUS_LABELS[item.status]}</span>
              </div>

              <div className="order-details">
                <div>
                  <small>GAME FUNDS</small>
                  <strong>{Number(item.amount_b).toLocaleString('en-NG')}B</strong>
                </div>
                <div>
                  <small>PAYOUT</small>
                  <strong>{formatKobo(item.payout_kobo)}</strong>
                </div>
                <div>
                  <small>BANK</small>
                  <strong>{item.bank_name}</strong>
                </div>
                <div>
                  <small>ACCOUNT NUMBER</small>
                  <strong>{item.account_number}</strong>
                </div>
                <div>
                  <small>ACCOUNT NAME</small>
                  <strong>{item.account_name}</strong>
                </div>
                <div className="order-id">
                  <small>SELL REFERENCE</small>
                  <strong>{item.id}</strong>
                </div>
              </div>

              <div className="sell-admin-actions">
                {['awaiting_transfer', 'pending_review'].includes(item.status) && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setPendingDeleteSellId(null);
                      setPendingAction({ id: item.id, status: 'received' });
                    }}
                  >
                    Confirm game funds received
                  </button>
                )}
                {item.status === 'received' && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setPendingDeleteSellId(null);
                      setPendingAction({ id: item.id, status: 'paid' });
                    }}
                  >
                    Mark payout sent
                  </button>
                )}
                {!['paid', 'cancelled', 'failed'].includes(item.status) && (
                  <>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setPendingDeleteSellId(null);
                        setPendingAction({ id: item.id, status: 'cancelled' });
                      }}
                    >
                      Cancel request
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setPendingDeleteSellId(null);
                        setPendingAction({ id: item.id, status: 'failed' });
                      }}
                    >
                      Mark failed
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="admin-delete-btn"
                  disabled={loading}
                  onClick={() => {
                    setPendingAction(null);
                    setPendingDeleteSellId(item.id);
                  }}
                >
                  <Trash2 size={14} /> Delete order
                </button>
              </div>

              {pendingAction && pendingAction.id === item.id && (
                <div className="inline-confirm">
                  <p>{actionPrompts[pendingAction.status]}</p>
                  <div className="inline-confirm-actions">
                    <button
                      type="button"
                      className="confirm-yes"
                      onClick={() => updateSellStatus(item, pendingAction.status)}
                    >
                      Confirm
                    </button>
                    <button type="button" onClick={() => setPendingAction(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {pendingDeleteSellId === item.id && (
                <div className="inline-confirm">
                  <p>Permanently delete this sell request for @{item.username}?</p>
                  <div className="inline-confirm-actions">
                    <button
                      type="button"
                      className="confirm-yes"
                      onClick={() => deleteSellRequest(item)}
                    >
                      Delete permanently
                    </button>
                    <button type="button" onClick={() => setPendingDeleteSellId(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))
        ) : (
          <p className="admin-empty">
            {loading ? 'Loading sell requests...' : 'No sell requests found.'}
          </p>
        )}
      </div>
    </section>
  );
}

function isoToWatDatetimeLocal(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 60 * 60 * 1000).toISOString().slice(0, 16);
}

function watDatetimeLocalToIso(val: string): string | null {
  const clean = val.trim();
  if (!clean) return null;
  const parsed = Date.parse(`${clean}:00+01:00`);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function formatWatHourSelectLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const pad = String(h).padStart(2, '0');
  const ampm = h === 0 ? '12 am' : h === 12 ? '12 pm' : h > 12 ? `${h - 12} pm` : `${h} am`;
  return `${pad}:00 WAT (${ampm})`;
}

function AdminPromoAndHistory() {
  const [claims, setClaims] = useState<PromoClaimRecord[]>([]);
  const [history, setHistory] = useState<TransactionHistoryRecord[]>([]);
  const [promoOpen, setPromoOpen] = useState<boolean | null>(null);
  const [promoForceOpen, setPromoForceOpen] = useState(false);
  const [drop1Hour, setDrop1Hour] = useState(9);
  const [drop2Hour, setDrop2Hour] = useState(18);
  const [nextDropInput, setNextDropInput] = useState('');
  const [savedNextDropAt, setSavedNextDropAt] = useState<string | null>(null);
  const [todaySpots, setTodaySpots] = useState<{
    claimDay: string;
    drop1Count: number;
    drop2Count: number;
  } | null>(null);
  const [promoSaving, setPromoSaving] = useState(false);
  const [promoMsg, setPromoMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingPromo, setPendingPromo] = useState<{
    claim: PromoClaimRecord;
    status: 'delivered' | 'failed';
  } | null>(null);
  const [pendingDeleteClaim, setPendingDeleteClaim] = useState<PromoClaimRecord | null>(null);

  async function loadPromoHistory() {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await adminLoadPromoAndHistory();
      setLoading(false);
      setClaims(data.claims);
      setHistory(data.history);
      setPromoOpen(data.promoOpen);
      setPromoForceOpen(data.promoForceOpen);
      setDrop1Hour(data.promoDrop1Hour);
      setDrop2Hour(data.promoDrop2Hour);
      setSavedNextDropAt(data.promoNextDropAt);
      setNextDropInput(isoToWatDatetimeLocal(data.promoNextDropAt));
      setTodaySpots(data.todaySpots);
    } catch {
      setLoading(false);
      setErrorMsg('Could not load promotion claims or transaction history.');
    }
  }

  useEffect(() => {
    loadPromoHistory();
  }, []);

  async function savePromoAccess(
    nextOpen: boolean,
    nextForce: boolean,
    overrideNextDrop?: string | null
  ) {
    setPromoSaving(true);
    setErrorMsg('');
    setPromoMsg('');
    const nextDropToSave =
      overrideNextDrop !== undefined
        ? overrideNextDrop
        : !nextOpen
        ? null
        : savedNextDropAt;
    try {
      await adminSavePromoConfig({
        promoOpen: nextOpen,
        promoForceOpen: nextForce,
        promoDrop1Hour: drop1Hour,
        promoDrop2Hour: drop2Hour,
        promoNextDropAt: nextDropToSave,
      });
      setPromoOpen(nextOpen);
      setPromoForceOpen(nextForce);
      setSavedNextDropAt(nextDropToSave);
      setNextDropInput(isoToWatDatetimeLocal(nextDropToSave));
      setPromoSaving(false);
      setPromoMsg(
        !nextOpen
          ? 'Daily Drop is now closed to new claims.'
          : nextForce
          ? 'Daily Drop is open manually right now (anytime).'
          : 'Daily Drop is open on schedule.'
      );
    } catch {
      setPromoSaving(false);
      setErrorMsg('Could not update Daily Drop access. Refresh and try again.');
    }
  }

  async function savePromoSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (promoOpen === null) return;
    setPromoSaving(true);
    setErrorMsg('');
    setPromoMsg('');

    const parsedNextIso = watDatetimeLocalToIso(nextDropInput);
    const h1 = Math.min(drop1Hour, drop2Hour);
    const h2 = Math.max(drop1Hour, drop2Hour);

    try {
      await adminSavePromoConfig({
        promoOpen,
        promoForceOpen,
        promoDrop1Hour: h1,
        promoDrop2Hour: h2,
        promoNextDropAt: parsedNextIso,
      });
      setDrop1Hour(h1);
      setDrop2Hour(h2);
      setSavedNextDropAt(parsedNextIso);
      setNextDropInput(isoToWatDatetimeLocal(parsedNextIso));
      setPromoSaving(false);
      setPromoMsg(
        parsedNextIso
          ? `Open times saved. Next drop scheduled for ${new Date(parsedNextIso).toLocaleString(
              'en-NG',
              { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' }
            )} WAT.`
          : `Daily open times saved (${formatWatHourSelectLabel(h1)} & ${formatWatHourSelectLabel(
              h2
            )}).`
      );
    } catch {
      setPromoSaving(false);
      setErrorMsg('Could not save Daily Drop open time. Refresh and try again.');
    }
  }

  async function clearNextDropTime() {
    if (promoOpen === null) return;
    setPromoSaving(true);
    setErrorMsg('');
    setPromoMsg('');
    try {
      await adminSavePromoConfig({
        promoOpen,
        promoForceOpen,
        promoDrop1Hour: drop1Hour,
        promoDrop2Hour: drop2Hour,
        promoNextDropAt: null,
      });
      setSavedNextDropAt(null);
      setNextDropInput('');
      setPromoSaving(false);
      setPromoMsg('Custom next drop time cleared. Storefront follows the daily WAT schedule.');
    } catch {
      setPromoSaving(false);
      setErrorMsg('Could not clear custom next drop time.');
    }
  }

  async function resetTodaySpots() {
    setPromoSaving(true);
    setErrorMsg('');
    setPromoMsg('');
    try {
      const reset = await adminResetTodayPromoSpots();
      setTodaySpots(reset);
      setPromoSaving(false);
      setPromoMsg(`Today's spots (${reset.claimDay}) reset to 0/5.`);
    } catch {
      setPromoSaving(false);
      setErrorMsg('Could not reset today’s spot counters.');
    }
  }

  async function updatePromo(claim: PromoClaimRecord, status: 'delivered' | 'failed') {
    setPendingPromo(null);
    setLoading(true);
    setErrorMsg('');
    try {
      await adminUpdatePromoStatus(claim.id, claim.status, status);
      setLoading(false);
      await loadPromoHistory();
    } catch {
      setLoading(false);
      setErrorMsg('Could not update this claim. Please refresh.');
    }
  }

  async function deleteClaim(claim: PromoClaimRecord) {
    setPendingDeleteClaim(null);
    setLoading(true);
    setErrorMsg('');
    setPromoMsg('');
    try {
      await adminDeletePromoClaim(claim);
      setClaims((prev) => prev.filter((c) => c.id !== claim.id));
      setPromoMsg(`Claim for @${claim.username} deleted.`);
      setLoading(false);
      await loadPromoHistory();
    } catch {
      setLoading(false);
      setErrorMsg('Could not delete this claim. Please refresh.');
    }
  }

  return (
    <section className="admin-sells">
      <div className="admin-list-head">
        <div>
          <span className="admin-eyebrow">DAILY DROP</span>
          <h2>Promotion claims</h2>
          <p>
            Open or close The Daily Drop anytime, set the next drop open time, manually verify
            usernames, and send 20M. A claim does not verify account ownership or send funds
            automatically.
          </p>
        </div>
        <div className="admin-actions">
          <button type="button" onClick={loadPromoHistory} disabled={loading}>
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </div>

      <div className="buying-status-card daily-drop-admin-card">
        <div className="buying-control">
          <div>
            <span className="admin-eyebrow">DAILY DROP ACCESS</span>
            <strong>
              {promoOpen === null
                ? 'Checking status...'
                : promoOpen
                ? 'Daily Drop is open'
                : 'Daily Drop is closed'}
            </strong>
            <p>
              {promoOpen === null
                ? 'Refresh to check the current Daily Drop setting.'
                : promoOpen
                ? promoForceOpen
                  ? 'Players can claim 20M right now regardless of the schedule clock.'
                  : `Players can claim 20M at ${formatWatHourSelectLabel(
                      drop1Hour
                    )} and ${formatWatHourSelectLabel(drop2Hour)}.`
                : savedNextDropAt && Date.parse(savedNextDropAt) > Date.now()
                ? `Closed until ${new Date(savedNextDropAt).toLocaleString('en-NG', {
                    timeZone: 'Africa/Lagos',
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })} WAT (opens automatically at that time).`
                : 'The storefront shows Daily Drop as closed and blocks new claims.'}
            </p>
          </div>
          <button
            type="button"
            className="buying-switch"
            role="switch"
            aria-checked={promoOpen === true}
            aria-label="Open or close The Daily Drop"
            disabled={promoOpen === null || promoSaving}
            onClick={() => savePromoAccess(!promoOpen, promoForceOpen)}
          >
            <span className="buying-switch-knob" />
          </button>
        </div>

        <div className="daily-drop-mode-row">
          <small>
            Claim schedule mode when open (5 spots per drop, 1 claim per username per day):
          </small>
          <div className="daily-drop-mode-buttons">
            <button
              type="button"
              className={!promoForceOpen ? 'active' : ''}
              disabled={promoOpen === null || promoSaving}
              onClick={() => savePromoAccess(promoOpen ?? true, false, savedNextDropAt)}
            >
              Daily WAT schedule
            </button>
            <button
              type="button"
              className={promoForceOpen ? 'active' : ''}
              disabled={promoOpen === null || promoSaving}
              onClick={() => savePromoAccess(promoOpen ?? true, true, savedNextDropAt)}
            >
              Open manually anytime
            </button>
          </div>
        </div>

        <form className="daily-drop-schedule-form" onSubmit={savePromoSchedule}>
          <div className="daily-drop-schedule-grid">
            <label>
              Drop 1 open time (WAT)
              <select
                value={drop1Hour}
                disabled={promoOpen === null || promoSaving}
                onChange={(e) => setDrop1Hour(Number(e.target.value))}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {formatWatHourSelectLabel(h)}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Drop 2 open time (WAT)
              <select
                value={drop2Hour}
                disabled={promoOpen === null || promoSaving}
                onChange={(e) => setDrop2Hour(Number(e.target.value))}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {formatWatHourSelectLabel(h)}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Next drop open time (WAT · optional)
              <input
                type="datetime-local"
                value={nextDropInput}
                disabled={promoOpen === null || promoSaving}
                onChange={(e) => setNextDropInput(e.target.value)}
              />
            </label>
          </div>

          <div className="daily-drop-schedule-footer">
            <small>
              Enter a specific Next drop time in Nigeria time (WAT) to display that countdown on
              &ldquo;This drop is full&rdquo; or auto-reopen a closed drop at that exact time.
            </small>
            <div className="daily-drop-schedule-actions">
              {(nextDropInput || savedNextDropAt) && (
                <button
                  type="button"
                  className="admin-secondary-btn"
                  disabled={promoOpen === null || promoSaving}
                  onClick={clearNextDropTime}
                >
                  Clear next drop
                </button>
              )}
              <button
                type="submit"
                className="admin-save-ticket"
                disabled={promoOpen === null || promoSaving}
              >
                {promoSaving ? 'Saving...' : 'Save open time'}
              </button>
            </div>
          </div>
        </form>

        {todaySpots && (
          <div className="daily-drop-spots-row">
            <small>
              Today ({todaySpots.claimDay}): Drop 1 ({todaySpots.drop1Count}/5) · Drop 2 (
              {todaySpots.drop2Count}/5)
            </small>
            {(todaySpots.drop1Count > 0 || todaySpots.drop2Count > 0) && (
              <button
                type="button"
                className="admin-secondary-btn"
                disabled={promoSaving}
                onClick={resetTodaySpots}
              >
                Reset today&apos;s spots
              </button>
            )}
          </div>
        )}
      </div>

      {promoMsg && (
        <p className="admin-message" role="status">
          {promoMsg}
        </p>
      )}

      {errorMsg && (
        <p className="admin-error" role="alert">
          {errorMsg}
        </p>
      )}

      <div className="admin-orders">
        {claims.length ? (
          claims.map((claim) => (
            <article className="admin-order" key={claim.id}>
              <div className="admin-order-top">
                <div>
                  <span className="order-date">
                    {claim.claim_day} · {claim.drop_no === 1 ? '9 am' : '6 pm'} WAT
                  </span>
                  <h3>@{claim.username}</h3>
                </div>
                <span className="sell-admin-status">{claim.status}</span>
              </div>
              <div className="order-details">
                <div className="order-id">
                  <small>CLAIM REFERENCE</small>
                  <strong>{claim.id}</strong>
                </div>
              </div>

              <div className="sell-admin-actions">
                {claim.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setPendingDeleteClaim(null);
                        setPendingPromo({ claim, status: 'delivered' });
                      }}
                    >
                      Mark 20M sent
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setPendingDeleteClaim(null);
                        setPendingPromo({ claim, status: 'failed' });
                      }}
                    >
                      Mark failed
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="admin-delete-btn"
                  disabled={loading}
                  onClick={() => {
                    setPendingPromo(null);
                    setPendingDeleteClaim(claim);
                  }}
                >
                  <Trash2 size={14} /> Delete order
                </button>
              </div>

              {pendingPromo && pendingPromo.claim.id === claim.id && (
                <div className="inline-confirm">
                  <p>
                    {pendingPromo.status === 'delivered'
                      ? 'Have you manually sent 20M to this username?'
                      : 'Mark this claim as failed?'}
                  </p>
                  <div className="inline-confirm-actions">
                    <button
                      type="button"
                      className="confirm-yes"
                      onClick={() => updatePromo(claim, pendingPromo.status)}
                    >
                      Confirm
                    </button>
                    <button type="button" onClick={() => setPendingPromo(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {pendingDeleteClaim && pendingDeleteClaim.id === claim.id && (
                <div className="inline-confirm">
                  <p>Delete this Daily Drop claim for @{claim.username}?</p>
                  <div className="inline-confirm-actions">
                    <button
                      type="button"
                      className="confirm-yes"
                      onClick={() => deleteClaim(claim)}
                    >
                      Delete permanently
                    </button>
                    <button type="button" onClick={() => setPendingDeleteClaim(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))
        ) : (
          <p className="admin-empty">No claims yet.</p>
        )}
      </div>

      <details className="password-settings">
        <summary>
          Transaction history <span>View recent activity ↓</span>
        </summary>
        <div className="rates-content">
          <p>Latest 200 status changes recorded. Statuses are entered manually.</p>
          {history.length ? (
            <div className="history-list">
              {history.map((item) => (
                <div key={item.id}>
                  <small>
                    {new Date(item.created_at).toLocaleString('en-NG', {
                      timeZone: 'Africa/Lagos',
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}{' '}
                    WAT · {item.category.replaceAll('_', ' ')}
                  </small>
                  <strong>
                    {item.previous_status || 'Created'} → {item.new_status}
                  </strong>
                  <span>{item.reference}</span>
                </div>
              ))}
            </div>
          ) : (
            <p>No history yet.</p>
          )}
        </div>
      </details>
    </section>
  );
}

function getDirectContactAction(ticket: SupportTicketRecord): {
  kind: 'email' | 'whatsapp';
  href: string;
  label: string;
} | null {
  const raw = (ticket.contact || '').trim();
  if (!raw) return null;
  if (raw.includes('@') && raw.includes('.')) {
    const subject = `Funds4LagosLife Support · Ticket ${ticket.id}`;
    return {
      kind: 'email',
      href: `mailto:${raw}?subject=${encodeURIComponent(subject)}`,
      label: 'Email player',
    };
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 7) {
    const waDigits =
      digits.startsWith('0') && digits.length <= 11 ? `234${digits.slice(1)}` : digits;
    const text = `Hello @${ticket.username}, this is Funds4LagosLife Support regarding your ticket (${ticket.id}): `;
    return {
      kind: 'whatsapp',
      href: `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}`,
      label: 'Message on WhatsApp',
    };
  }
  return null;
}

function AdminTicketCard({
  ticket,
  onNotify,
  onError,
}: {
  ticket: SupportTicketRecord;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [messages, setMessages] = useState<TicketMessageRecord[]>([]);
  const [msgDraft, setMsgDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<TicketStatus>(ticket.status);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(false);

  useEffect(() => {
    setStatusDraft(ticket.status);
  }, [ticket.status]);

  useEffect(() => {
    const unsub = subscribeTicketMessages(ticket.id, (list) => {
      setMessages(list);
    });
    return () => unsub();
  }, [ticket.id]);

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    const cleanText = msgDraft.trim();
    if (!cleanText) return;
    setSaving(true);
    onError('');
    onNotify('');
    try {
      await adminSendTicketMessage({
        ticketId: ticket.id,
        prevStatus: ticket.status,
        nextStatus: statusDraft,
        text: cleanText,
      });
      setMsgDraft('');
      onNotify(`Message sent to @${ticket.username}.`);
    } catch {
      onError('Could not send message to this ticket.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusOnly() {
    setSaving(true);
    onError('');
    onNotify('');
    try {
      await adminUpdateTicket(
        ticket.id,
        ticket.status,
        statusDraft,
        ticket.admin_reply || ''
      );
      onNotify(`Ticket status updated for @${ticket.username}.`);
    } catch {
      onError('Could not update ticket status.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTicket() {
    setPendingDelete(false);
    setSaving(true);
    onError('');
    onNotify('');
    try {
      await adminDeleteSupportTicket(ticket.id, ticket.status);
      onNotify(`Support ticket for @${ticket.username} deleted.`);
    } catch {
      onError('Could not delete this support ticket.');
      setSaving(false);
    }
  }

  const directContact = getDirectContactAction(ticket);

  return (
    <article className="admin-order">
      <div className="admin-order-top">
        <div>
          <span className="order-date">
            {new Date(ticket.created_at).toLocaleString('en-NG', {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: 'Africa/Lagos',
            })}{' '}
            WAT · {ticket.category}
          </span>
          <h3>@{ticket.username}</h3>
        </div>
        <span className="sell-admin-status">
          {ADMIN_TICKET_STATUS_LABELS[ticket.status] || ticket.status}
        </span>
      </div>

      <div className="order-details">
        <div>
          <small>CONTACT</small>
          <strong>{ticket.contact || 'Not provided'}</strong>
          {directContact && (
            <a
              className="admin-direct-link"
              href={directContact.href}
              target={directContact.kind === 'whatsapp' ? '_blank' : undefined}
              rel={directContact.kind === 'whatsapp' ? 'noopener noreferrer' : undefined}
            >
              {directContact.kind === 'whatsapp' ? (
                <MessageCircle size={13} />
              ) : (
                <Mail size={13} />
              )}{' '}
              {directContact.label}
            </a>
          )}
        </div>
        <div>
          <small>RELATED REF</small>
          <strong>{ticket.reference || 'Not provided'}</strong>
        </div>
        <div className="order-id">
          <small>TICKET ID</small>
          <strong>{ticket.id}</strong>
        </div>
      </div>

      <div className="ticket-thread">
        <div className="ticket-msg ticket-msg-player">
          <div className="ticket-msg-meta">
            <span>@{ticket.username}</span>
            <time>
              {new Date(ticket.created_at).toLocaleString('en-NG', {
                dateStyle: 'short',
                timeStyle: 'short',
                timeZone: 'Africa/Lagos',
              })}
            </time>
          </div>
          <p>{ticket.message}</p>
        </div>

        {messages.length === 0 && ticket.admin_reply && (
          <div className="ticket-msg ticket-msg-admin">
            <div className="ticket-msg-meta">
              <span>Admin Support</span>
            </div>
            <p>{ticket.admin_reply}</p>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`ticket-msg ${
              msg.sender === 'admin' ? 'ticket-msg-admin' : 'ticket-msg-player'
            }`}
          >
            <div className="ticket-msg-meta">
              <span>{msg.sender === 'admin' ? 'Admin (You)' : `@${ticket.username}`}</span>
              <time>
                {new Date(msg.created_at).toLocaleString('en-NG', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                  timeZone: 'Africa/Lagos',
                })}
              </time>
            </div>
            <p>{msg.text}</p>
          </div>
        ))}
      </div>

      <form className="admin-ticket-reply" onSubmit={handleSendMessage}>
        <label>
          Send message or reply to @{ticket.username}
          <textarea
            className="ticket-textarea"
            rows={2}
            maxLength={1500}
            value={msgDraft}
            onChange={(e) => setMsgDraft(e.target.value)}
            placeholder="Write a message the player will see live in their ticket thread..."
          />
        </label>

        <div className="order-footer">
          <label>
            Status{' '}
            <select
              value={statusDraft}
              disabled={saving}
              onChange={(e) => setStatusDraft(e.target.value as TicketStatus)}
            >
              {Object.entries(ADMIN_TICKET_STATUS_LABELS).map(([k, label]) => (
                <option value={k} key={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="admin-ticket-actions">
            {statusDraft !== ticket.status && (
              <button
                type="button"
                className="admin-secondary-btn"
                disabled={saving}
                onClick={handleStatusOnly}
              >
                Update status
              </button>
            )}
            <button
              type="submit"
              className="admin-save-ticket"
              disabled={saving || !msgDraft.trim()}
            >
              <Send size={13} /> {saving ? 'Sending...' : 'Send message'}
            </button>
            <button
              type="button"
              className="admin-delete-btn"
              disabled={saving}
              onClick={() => setPendingDelete(true)}
            >
              <Trash2 size={14} /> Delete ticket
            </button>
          </div>
        </div>
      </form>

      {pendingDelete && (
        <div className="inline-confirm">
          <p>Permanently delete this support ticket for @{ticket.username}?</p>
          <div className="inline-confirm-actions">
            <button
              type="button"
              className="confirm-yes"
              onClick={handleDeleteTicket}
            >
              Delete permanently
            </button>
            <button type="button" onClick={() => setPendingDelete(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function AdminSupportTickets() {
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setLoading(true);
    const unsub = adminSubscribeTickets(
      (data) => {
        setLoading(false);
        setTickets(data);
      },
      () => {
        setLoading(false);
        setErrorMsg('Could not load support tickets.');
      }
    );
    return () => unsub();
  }, []);

  return (
    <section className="admin-sells" id="admin-tickets">
      <div className="admin-list-head">
        <div>
          <span className="admin-eyebrow">SUPPORT DESK</span>
          <h2>Support tickets</h2>
          <p>
            Reply inside any player ticket, send direct follow-up messages, or reach them via
            WhatsApp/email.
          </p>
        </div>
      </div>

      {errorMsg && (
        <p className="admin-error" role="alert">
          {errorMsg}
        </p>
      )}
      {message && (
        <p className="admin-message" role="status">
          {message}
        </p>
      )}

      <div className="admin-orders">
        {tickets.length ? (
          tickets.map((ticket) => (
            <AdminTicketCard
              key={ticket.id}
              ticket={ticket}
              onNotify={setMessage}
              onError={setErrorMsg}
            />
          ))
        ) : (
          <p className="admin-empty">
            {loading ? 'Loading tickets...' : 'No support tickets yet.'}
          </p>
        )}
      </div>
    </section>
  );
}

const BROADCAST_CATEGORY_LABELS: Record<AnnouncementCategory, string> = {
  update: 'Shop update',
  promo: 'Daily Drop',
  rates: 'Rates update',
  alert: 'Important alert',
};

function AdminBroadcasts() {
  const [items, setItems] = useState<AnnouncementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>('update');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setLoading(true);
    const unsub = adminSubscribeAnnouncements(
      (list) => {
        setLoading(false);
        setItems(list);
      },
      () => {
        setLoading(false);
        setErrorMsg('Could not load sent website notifications.');
      }
    );
    return () => unsub();
  }, []);

  async function handleSendNotification(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (cleanTitle.length < 2 || cleanBody.length < 2) {
      setErrorMsg('Enter both a title and a message.');
      return;
    }
    setSending(true);
    setErrorMsg('');
    setMessage('');
    try {
      await adminCreateAnnouncement({
        title: cleanTitle,
        category,
        body: cleanBody,
      });
      setTitle('');
      setBody('');
      setCategory('update');
      setMessage('Notification sent to visitors with notifications enabled.');
    } catch {
      setErrorMsg('Could not send notification right now.');
    } finally {
      setSending(false);
    }
  }

  async function handleToggleActive(item: AnnouncementRecord) {
    setBusyId(item.id);
    setErrorMsg('');
    setMessage('');
    try {
      await adminToggleAnnouncementActive(item);
      setMessage(
        item.active
          ? `Notification "${item.title}" hidden from visitors.`
          : `Notification "${item.title}" is now visible on the site.`
      );
    } catch {
      setErrorMsg('Could not update notification visibility.');
    } finally {
      setBusyId('');
    }
  }

  async function handleDelete(item: AnnouncementRecord) {
    setPendingDeleteId('');
    setBusyId(item.id);
    setErrorMsg('');
    setMessage('');
    try {
      await adminDeleteAnnouncement(item);
      setMessage(`Notification "${item.title}" deleted.`);
    } catch {
      setErrorMsg('Could not delete notification.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="admin-sells" id="admin-notifications">
      <div className="admin-list-head">
        <div>
          <span className="admin-eyebrow">WEBSITE NOTIFICATIONS</span>
          <h2>Send visitor updates</h2>
          <p>
            Publish alerts for visitors who accept website notifications (Daily Drop openings,
            rate updates, or shop news).
          </p>
        </div>
      </div>

      <form className="buying-status-card admin-broadcast-form" onSubmit={handleSendNotification}>
        <div className="admin-broadcast-grid">
          <label>
            Notification title
            <input
              type="text"
              maxLength={100}
              required
              value={title}
              disabled={sending}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Daily Drop is open now!"
            />
          </label>

          <label>
            Category
            <select
              value={category}
              disabled={sending}
              onChange={(e) => setCategory(e.target.value as AnnouncementCategory)}
            >
              <option value="update">Shop update</option>
              <option value="promo">Daily Drop</option>
              <option value="rates">Rates update</option>
              <option value="alert">Important alert</option>
            </select>
          </label>
        </div>

        <label className="admin-broadcast-body-label">
          Message update
          <textarea
            className="admin-broadcast-textarea"
            rows={3}
            maxLength={500}
            required
            value={body}
            disabled={sending}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write the message visitors will receive as a live alert and in their Updates inbox..."
          />
        </label>

        <div className="daily-drop-schedule-footer">
          <small>
            Visitors who clicked &ldquo;Allow notifications&rdquo; get an instant toast and browser
            popup when you send.
          </small>
          <button
            type="submit"
            className="admin-save-ticket"
            disabled={sending || title.trim().length < 2 || body.trim().length < 2}
          >
            <Bell size={13} /> {sending ? 'Sending...' : 'Send notification'}
          </button>
        </div>
      </form>

      {errorMsg && (
        <p className="admin-error" role="alert">
          {errorMsg}
        </p>
      )}
      {message && (
        <p className="admin-message" role="status">
          {message}
        </p>
      )}

      <div className="admin-orders">
        {items.length ? (
          items.map((item) => (
            <article className="admin-order" key={item.id}>
              <div className="admin-order-top">
                <div>
                  <span className="order-date">
                    {BROADCAST_CATEGORY_LABELS[item.category]} ·{' '}
                    {new Date(item.created_at).toLocaleString('en-NG', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'Africa/Lagos',
                    })}{' '}
                    WAT
                  </span>
                  <h3>{item.title}</h3>
                </div>
                <span className="sell-admin-status">
                  {item.active ? 'Active on site' : 'Hidden'}
                </span>
              </div>

              <p className="admin-broadcast-body">{item.body}</p>

              <div className="sell-admin-actions">
                <button
                  type="button"
                  className="admin-secondary-btn"
                  disabled={busyId === item.id}
                  onClick={() => handleToggleActive(item)}
                >
                  {item.active ? (
                    <>
                      <EyeOff size={13} /> Hide from site
                    </>
                  ) : (
                    <>
                      <Eye size={13} /> Show on site
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="admin-delete-btn"
                  disabled={busyId === item.id}
                  onClick={() => setPendingDeleteId(item.id)}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>

              {pendingDeleteId === item.id && (
                <div className="inline-confirm">
                  <p>Permanently delete notification &ldquo;{item.title}&rdquo;?</p>
                  <div className="inline-confirm-actions">
                    <button
                      type="button"
                      className="confirm-yes"
                      onClick={() => handleDelete(item)}
                    >
                      Delete permanently
                    </button>
                    <button type="button" onClick={() => setPendingDeleteId('')}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))
        ) : (
          <p className="admin-empty">
            {loading ? 'Loading sent notifications...' : 'No website notifications sent yet.'}
          </p>
        )}
      </div>
    </section>
  );
}

interface AdminPageProps {
  onNavigate: (path: string) => void;
}

interface GoogleGsiWindow {
  google?: {
    accounts?: {
      id?: {
        initialize: (cfg: {
          client_id: string;
          callback: (response: { credential?: string }) => void;
          ux_mode?: string;
        }) => void;
        renderButton: (
          el: HTMLElement,
          options: {
            theme?: string;
            size?: string;
            shape?: string;
            text?: string;
            width?: number;
          }
        ) => void;
      };
    };
  };
}

export function AdminPage({ onNavigate }: AdminPageProps) {
  const [user, setUser] = useState<User | null>(null);
  const [isApprovedAdmin, setIsApprovedAdmin] = useState(false);
  const [checking, setChecking] = useState(true);
  const [gsiReady, setGsiReady] = useState(false);
  const gsiBtnRef = useRef<HTMLDivElement>(null);

  const [allOrders, setAllOrders] = useState<OrderRecord[]>([]);
  const [searchOrders, setSearchOrders] = useState<OrderRecord[] | null>(null);
  const [quoteOrders, setQuoteOrders] = useState<OrderRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchDraft, setSearchDraft] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [message, setMessage] = useState('');
  const [pendingOrderChange, setPendingOrderChange] = useState<{
    order: OrderRecord;
    status: OrderStatus;
  } | null>(null);
  const [pendingOrderDelete, setPendingOrderDelete] = useState<OrderRecord | null>(null);
  const ordersSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        setIsApprovedAdmin(false);
        setChecking(false);
        return;
      }
      const approved = await checkIsApprovedAdmin(
        currentUser.uid,
        currentUser.email,
        currentUser.emailVerified
      );
      setIsApprovedAdmin(approved);
      setChecking(false);
      if (approved) {
        ensureAdminSeeded().catch(() => {
          // ignore non-fatal seed race
        });
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (checking || (user && isApprovedAdmin) || !OAUTH_CLIENT_ID) return;
    let active = true;

    function initGsi() {
      const gsi = (window as unknown as GoogleGsiWindow).google?.accounts?.id;
      if (!gsi || !gsiBtnRef.current || !active) return;

      gsi.initialize({
        client_id: OAUTH_CLIENT_ID,
        callback: async (response: { credential?: string }) => {
          if (!response.credential) return;
          setLoading(true);
          setErrorMsg('');
          try {
            const cred = GoogleAuthProvider.credential(response.credential);
            await signInWithCredential(auth, cred);
          } catch {
            setErrorMsg('Could not sign in with Google. Please try again.');
          } finally {
            setLoading(false);
          }
        },
        ux_mode: 'popup',
      });

      gsiBtnRef.current.innerHTML = '';
      gsi.renderButton(gsiBtnRef.current, {
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: 'signin_with',
        width: 320,
      });
      setGsiReady(true);
    }

    const existingGsi = (window as unknown as GoogleGsiWindow).google?.accounts?.id;
    if (existingGsi) {
      initGsi();
      return () => {
        active = false;
      };
    }

    const scriptId = 'google-gsi-client';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    const onLoad = () => initGsi();
    script.addEventListener('load', onLoad);

    return () => {
      active = false;
      script?.removeEventListener('load', onLoad);
    };
  }, [checking, user, isApprovedAdmin]);

  useEffect(() => {
    if (!isApprovedAdmin) return;
    setLoading(true);
    const unsub = adminSubscribeOrders(
      (data) => {
        setLoading(false);
        setAllOrders(data);
      },
      () => {
        setLoading(false);
        setErrorMsg('Could not load orders. Try refreshing.');
      }
    );
    return () => unsub();
  }, [isApprovedAdmin]);

  useEffect(() => {
    if (!isApprovedAdmin || statusFilter !== 'awaiting_transfer') return;
    adminFetchUnconvertedQuotes()
      .then((quotes) => setQuoteOrders(quotes))
      .catch(() => setQuoteOrders([]));
  }, [isApprovedAdmin, statusFilter]);

  async function loadOrders(queryText = activeSearch) {
    if (!isApprovedAdmin) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await adminFetchOrdersAndQuotes(queryText);
      if (queryText.trim()) {
        setSearchOrders(data);
      } else {
        setSearchOrders(null);
        setAllOrders(data);
      }
      if (statusFilter === 'awaiting_transfer') {
        const quotes = await adminFetchUnconvertedQuotes();
        setQuoteOrders(quotes);
      }
      setLoading(false);
    } catch {
      setLoading(false);
      setErrorMsg('Could not load orders. Try refreshing.');
    }
  }

  async function handleGoogleLogin() {
    setLoading(true);
    setErrorMsg('');
    try {
      await signInWithPopup(auth, googleProvider);
      setLoading(false);
    } catch {
      setLoading(false);
      setErrorMsg('Could not sign in with Google. Please allow popups and try again.');
    }
  }

  async function handleLogout() {
    setLoading(true);
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
    setAllOrders([]);
    setSearchOrders(null);
    setQuoteOrders([]);
    setSearchDraft('');
    setActiveSearch('');
    setStatusFilter('all');
    setLoading(false);
  }

  async function applyOrderStatus(order: OrderRecord, status: OrderStatus) {
    setPendingOrderChange(null);
    setLoading(true);
    setErrorMsg('');
    setMessage('');
    try {
      await adminUpdateOrderStatus(order.id, order.status, status);
      setLoading(false);
      setAllOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status } : o)));
      setSearchOrders((prev) =>
        prev ? prev.map((o) => (o.id === order.id ? { ...o, status } : o)) : null
      );
      setMessage('Order status updated.');
    } catch {
      setLoading(false);
      setErrorMsg('Could not update the order. Please refresh and try again.');
    }
  }

  function handleSelectOrderStatus(order: OrderRecord, nextStatus: OrderStatus) {
    if (nextStatus === order.status) return;
    setPendingOrderDelete(null);
    if (nextStatus === 'paid' || nextStatus === 'delivered') {
      setPendingOrderChange({ order, status: nextStatus });
    } else {
      applyOrderStatus(order, nextStatus);
    }
  }

  async function deleteOrder(order: OrderRecord) {
    setPendingOrderDelete(null);
    setLoading(true);
    setErrorMsg('');
    setMessage('');
    try {
      await adminDeleteOrder(order.id, order.status);
      setAllOrders((prev) => prev.filter((o) => o.id !== order.id));
      setSearchOrders((prev) => (prev ? prev.filter((o) => o.id !== order.id) : null));
      setQuoteOrders((prev) => prev.filter((o) => o.id !== order.id));
      setMessage('Order deleted.');
      setLoading(false);
    } catch {
      setLoading(false);
      setErrorMsg('Could not delete this order. Refresh and try again.');
    }
  }

  const orders = activeSearch && searchOrders !== null ? searchOrders : allOrders;

  const visibleOrders =
    statusFilter === 'all'
      ? orders
      : statusFilter === 'awaiting_transfer' && !activeSearch
      ? quoteOrders
      : orders.filter((o) => o.status === statusFilter);

  const todayWatKey = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
  const deliveredOrders = allOrders.filter((o) => o.status === 'delivered');
  const paidOrders = allOrders.filter((o) => o.status === 'paid');
  const pendingReviewOrders = allOrders.filter((o) => o.status === 'pending_review');

  const deliveredRevenueNgn = deliveredOrders.reduce((sum, o) => sum + (Number(o.price_ngn) || 0), 0);
  const paidRevenueNgn = paidOrders.reduce((sum, o) => sum + (Number(o.price_ngn) || 0), 0);
  const totalRevenueMadeNgn = deliveredRevenueNgn + paidRevenueNgn;
  const pendingSalesNgn = pendingReviewOrders.reduce((sum, o) => sum + (Number(o.price_ngn) || 0), 0);
  const totalPipelineNgn = totalRevenueMadeNgn + pendingSalesNgn;

  const isCreatedTodayWat = (iso: string) => {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return false;
    return new Date(ms + 60 * 60 * 1000).toISOString().slice(0, 10) === todayWatKey;
  };
  const todayConfirmedOrders = allOrders.filter(
    (o) => (o.status === 'paid' || o.status === 'delivered') && isCreatedTodayWat(o.created_at)
  );
  const todayPendingOrders = pendingReviewOrders.filter((o) => isCreatedTodayWat(o.created_at));
  const todayRevenueNgn = todayConfirmedOrders.reduce(
    (sum, o) => sum + (Number(o.price_ngn) || 0),
    0
  );
  const todayPendingNgn = todayPendingOrders.reduce(
    (sum, o) => sum + (Number(o.price_ngn) || 0),
    0
  );

  function jumpToOrdersWithFilter(nextFilter: string) {
    setSearchDraft('');
    setActiveSearch('');
    setSearchOrders(null);
    setStatusFilter(nextFilter);
    ordersSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="admin-page">
      <header className="admin-header">
        <a
          href="/"
          className="admin-brand"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
        >
          <span>f4</span> Funds4LagosLife
        </a>
        <a
          href="/"
          className="admin-back"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
        >
          <ArrowLeft size={16} /> Back to shop
        </a>
      </header>

      {checking ? (
        <div className="admin-loading">Checking access...</div>
      ) : user && isApprovedAdmin ? (
        <main className="admin-content">
          <div className="admin-title-row">
            <div>
              <span className="admin-eyebrow">YOUR SHOP, IN ONE PLACE</span>
              <h1>
                Orders desk <span>✳</span>
              </h1>
              <p>Review payments and keep track of deliveries across all devices.</p>
            </div>
            <div className="admin-actions">
              <button type="button" onClick={() => loadOrders()} disabled={loading}>
                <RefreshCw size={16} /> Refresh
              </button>
              <button type="button" onClick={handleLogout} disabled={loading}>
                <LogOut size={16} /> Log out
              </button>
            </div>
          </div>

          <section className="admin-balance-section" aria-label="Sales and revenue balance">
            <div className="admin-balance-head">
              <div>
                <span className="admin-eyebrow">SALES &amp; REVENUE BALANCE</span>
                <h2>Revenue made &amp; pending sales</h2>
                <p>
                  Live totals across {allOrders.length >= 500 ? 'the latest 500' : `all ${allOrders.length}`}{' '}
                  submitted orders. Cancelled and failed orders are excluded.
                </p>
              </div>
              {pendingReviewOrders.length > 0 && (
                <button
                  type="button"
                  className="admin-secondary-btn"
                  onClick={() => jumpToOrdersWithFilter('pending_review')}
                >
                  Review {pendingReviewOrders.length} pending
                </button>
              )}
            </div>

            <div className="admin-balance-grid">
              <div className="balance-card balance-card-made">
                <span>REVENUE MADE SO FAR</span>
                <strong>{formatNgn(totalRevenueMadeNgn)}</strong>
                <small>
                  {deliveredOrders.length + paidOrders.length} confirmed ·{' '}
                  {formatNgn(deliveredRevenueNgn)} delivered · {formatNgn(paidRevenueNgn)} paid
                </small>
              </div>

              <div className="balance-card balance-card-pending">
                <span>PENDING SALES</span>
                <strong>{formatNgn(pendingSalesNgn)}</strong>
                <small>
                  {pendingReviewOrders.length}{' '}
                  {pendingReviewOrders.length === 1 ? 'order' : 'orders'} waiting for MONIE POINT
                  review
                </small>
              </div>

              <div className="balance-card">
                <span>TODAY&apos;S REVENUE (WAT)</span>
                <strong>{formatNgn(todayRevenueNgn)}</strong>
                <small>
                  {todayConfirmedOrders.length} confirmed today · {formatNgn(todayPendingNgn)}{' '}
                  pending today
                </small>
              </div>

              <div className="balance-card">
                <span>TOTAL ACTIVE PIPELINE</span>
                <strong>{formatNgn(totalPipelineNgn)}</strong>
                <small>
                  Confirmed revenue plus pending review sales
                </small>
              </div>
            </div>
          </section>

          <ManagePackPrices />
          <AdminSellDesk />
          <AdminSupportTickets />
          <AdminPromoAndHistory />
          <AdminBroadcasts />

          <div className="admin-warning" ref={ordersSectionRef}>
            <strong>Check MONIE POINT first.</strong> An order is not proof of payment. Verify the
            amount and sender in MONIE POINT before marking it paid or sending game funds.
          </div>

          <div className="admin-stats">
            <div>
              <span>ORDERS LOADED</span>
              <strong>{allOrders.length}</strong>
              <small>
                {allOrders.length >= 500 ? 'Most recent 500 orders' : 'Total orders in desk'}
              </small>
            </div>
            <div>
              <span>NEEDS REVIEW</span>
              <strong>{pendingReviewOrders.length}</strong>
              <small>{formatNgn(pendingSalesNgn)} pending sales</small>
            </div>
            <div>
              <span>READY TO SEND</span>
              <strong>{paidOrders.length}</strong>
              <small>{formatNgn(paidRevenueNgn)} confirmed paid</small>
            </div>
            <div>
              <span>DELIVERED</span>
              <strong>{deliveredOrders.length}</strong>
              <small>{formatNgn(deliveredRevenueNgn)} delivered</small>
            </div>
          </div>

          <div className="admin-list-head">
            <div>
              <h2>Your orders</h2>
              <p>Newest first, up to 500 results. Search by username or full order ID.</p>
            </div>
            <label>
              Show{' '}
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">All orders</option>
                {Object.entries(ADMIN_ORDER_STATUS_LABELS).map(([k, label]) => (
                  <option value={k} key={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <form
            className="admin-search"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = searchDraft.trim();
              setActiveSearch(trimmed);
              loadOrders(trimmed);
            }}
          >
            <label htmlFor="order-search">Find an order</label>
            <div>
              <input
                id="order-search"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Username or full order ID"
              />
              <button disabled={loading}>Search</button>
              {activeSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchDraft('');
                    setActiveSearch('');
                    setSearchOrders(null);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </form>

          {errorMsg && (
            <p className="admin-error" role="alert">
              {errorMsg}
            </p>
          )}
          {message && (
            <p className="admin-message" role="status">
              {message}
            </p>
          )}

          <div className="admin-orders">
            {loading && !visibleOrders.length ? (
              <p className="admin-empty">Loading orders...</p>
            ) : visibleOrders.length ? (
              visibleOrders.map((order) => (
                <article className="admin-order" key={order.id}>
                  <div className="admin-order-top">
                    <div>
                      <span className="order-date">
                        {new Date(order.created_at).toLocaleString('en-NG', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                          timeZone: 'Africa/Lagos',
                        })}{' '}
                        WAT
                      </span>
                      <h3>@{order.username}</h3>
                    </div>
                    <span className={`status status-${order.status}`}>
                      {ADMIN_ORDER_STATUS_LABELS[order.status] || order.status}
                    </span>
                  </div>

                  <div className="order-details">
                    <div>
                      <small>PACK</small>
                      <strong>{order.package_label} game funds</strong>
                    </div>
                    <div>
                      <small>AMOUNT</small>
                      <strong>{formatNgn(order.price_ngn)}</strong>
                    </div>
                    <div>
                      <small>SENDER NAME</small>
                      <strong>{order.sender_name || 'Not submitted'}</strong>
                    </div>
                    <div>
                      <small>TRANSFER REFERENCE</small>
                      <strong>{order.transfer_reference || 'Not provided'}</strong>
                    </div>
                    <div className="order-id">
                      <small>ORDER ID</small>
                      <strong>{order.id}</strong>
                    </div>
                    {order.quoted_at && (
                      <div>
                        <small>PRICE QUOTED</small>
                        <strong>
                          {new Date(order.quoted_at).toLocaleString('en-NG', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: 'Africa/Lagos',
                          })}{' '}
                          WAT
                        </strong>
                      </div>
                    )}
                  </div>

                  <div className="order-footer">
                    {order.quoteOnly ? (
                      <span>
                        Checkout started, but transfer details have not been submitted. Contact the
                        buyer to resolve it.
                      </span>
                    ) : (
                      <span>Update after checking payment or delivery.</span>
                    )}

                    <div className="admin-order-actions">
                      {!order.quoteOnly && (
                        <label>
                          Status{' '}
                          <select
                            value={order.status}
                            disabled={loading}
                            onChange={(e) =>
                              handleSelectOrderStatus(order, e.target.value as OrderStatus)
                            }
                          >
                            {Object.entries(ADMIN_ORDER_STATUS_LABELS)
                              .filter(([key]) => key !== 'awaiting_transfer')
                              .map(([key, label]) => (
                                <option value={key} key={key}>
                                  {label}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                      <button
                        type="button"
                        className="admin-delete-btn"
                        disabled={loading}
                        onClick={() => {
                          setPendingOrderChange(null);
                          setPendingOrderDelete(order);
                        }}
                      >
                        <Trash2 size={14} /> Delete order
                      </button>
                    </div>
                  </div>

                  {pendingOrderChange && pendingOrderChange.order.id === order.id && (
                    <div className="inline-confirm">
                      <p>
                        {pendingOrderChange.status === 'paid'
                          ? 'Have you verified this exact payment in MONIE POINT?'
                          : 'Have you sent the game funds to this player?'}
                      </p>
                      <div className="inline-confirm-actions">
                        <button
                          type="button"
                          className="confirm-yes"
                          onClick={() => applyOrderStatus(order, pendingOrderChange.status)}
                        >
                          Confirm
                        </button>
                        <button type="button" onClick={() => setPendingOrderChange(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {pendingOrderDelete && pendingOrderDelete.id === order.id && (
                    <div className="inline-confirm">
                      <p>
                        Permanently delete this {order.quoteOnly ? 'quote' : 'order'} for @
                        {order.username}?
                      </p>
                      <div className="inline-confirm-actions">
                        <button
                          type="button"
                          className="confirm-yes"
                          onClick={() => deleteOrder(order)}
                        >
                          Delete permanently
                        </button>
                        <button type="button" onClick={() => setPendingOrderDelete(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))
            ) : (
              <p className="admin-empty">No orders here yet.</p>
            )}
          </div>
        </main>
      ) : (
        <main className="admin-login-layout">
          <section className="admin-login">
            <div className="admin-login-icon">
              <ShieldCheck size={25} />
            </div>
            <span className="admin-eyebrow">FOR THE SHOP OWNER</span>
            <h1>Welcome back.</h1>
            <p>
              Sign in with your approved Google account to review orders and keep track of
              deliveries across all devices.
            </p>

            {user && !isApprovedAdmin && (
              <div className="admin-error" role="alert">
                Signed in as {user.email || 'unknown account'}, which is not approved for admin
                access.
              </div>
            )}

            {errorMsg && (
              <p className="admin-error" role="alert">
                {errorMsg}
              </p>
            )}

            <div className="admin-gsi-slot" ref={gsiBtnRef} />

            {!gsiReady && (
              <button
                type="button"
                disabled={loading}
                className="admin-primary"
                onClick={handleGoogleLogin}
              >
                {loading ? 'Signing in...' : 'Sign in with Google'}
              </button>
            )}

            {gsiReady && (
              <button
                type="button"
                disabled={loading}
                className="admin-fallback-btn"
                onClick={handleGoogleLogin}
              >
                Having trouble? Try standard popup
              </button>
            )}

            {user && !isApprovedAdmin && (
              <button
                type="button"
                disabled={loading}
                className="admin-back"
                onClick={handleLogout}
              >
                <LogOut size={16} /> Sign out and switch account
              </button>
            )}

            <div className="admin-login-foot">
              <ShieldCheck size={16} />
              <small>Only approved owner accounts can access this page.</small>
            </div>
          </section>

          <aside className="admin-welcome" aria-label="About the order desk">
            <div className="welcome-top">
              <span>THE OWNER'S CORNER</span>
              <span>✳</span>
            </div>
            <div className="welcome-copy">
              <div className="welcome-spark">✳</div>
              <h2>
                All your orders.
                <br />
                <em>One easy spot.</em>
              </h2>
              <p>
                Your little corner of Lagos Life. Keep an eye on every order from any device and get
                back to the game.
              </p>
            </div>
            <div className="welcome-list">
              <div>
                <span className="welcome-icon">
                  <ClipboardList size={18} />
                </span>
                <div>
                  <strong>See new orders</strong>
                  <small>Synced live across all devices</small>
                </div>
                <ArrowRight size={17} />
              </div>
              <div>
                <span className="welcome-icon">
                  <Banknote size={18} />
                </span>
                <div>
                  <strong>Keep track of payments</strong>
                  <small>Review, confirm, then deliver</small>
                </div>
                <Check size={17} />
              </div>
            </div>
            <div className="welcome-bottom">
              FUNDS4LAGOSLIFE <span>✳ &nbsp; MADE FOR YOUR GAME</span>
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
