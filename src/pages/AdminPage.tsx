import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  ClipboardList,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  ADMIN_ORDER_STATUS_LABELS,
  ADMIN_SELL_STATUS_LABELS,
  ADMIN_TICKET_STATUS_LABELS,
  formatKobo,
  formatNgn,
} from '../lib/constants';
import {
  BuyingTargetState,
  OrderRecord,
  OrderStatus,
  PackageItem,
  PromoClaimRecord,
  SellRequestRecord,
  SellStatus,
  SupportTicketRecord,
  TicketStatus,
  TransactionHistoryRecord,
} from '../lib/types';

const ADMIN_TOKEN_KEY = 'f4ll_admin_token';

function getStoredToken(): string {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY) || sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveStoredToken(token: string, rememberMe: boolean) {
  try {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    if (!token) return;
    if (rememberMe) localStorage.setItem(ADMIN_TOKEN_KEY, token);
    else sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

function PasswordSettings({ token }: { token: string }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (newPassword.length < 8) {
      setFeedback({ error: true, text: 'Choose a password with at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ error: true, text: 'The new passwords do not match.' });
      return;
    }
    if (newPassword === currentPassword) {
      setFeedback({ error: true, text: 'Choose a password different from your current one.' });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setSaving(false);
      if (res.status === 403) {
        setFeedback({ error: true, text: 'Current password could not be verified.' });
        return;
      }
      if (!res.ok) {
        setFeedback({
          error: true,
          text: 'Password could not be changed. Try a stronger password and try again.',
        });
        return;
      }
      setFeedback({ error: false, text: 'Password changed successfully.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswords(false);
    } catch {
      setSaving(false);
      setFeedback({ error: true, text: 'Could not update password.' });
    }
  }

  return (
    <details className="password-settings">
      <summary>
        Account settings <span>Change password ↓</span>
      </summary>
      <div className="password-settings-content">
        <h2>Change your password</h2>
        <p>Confirm your current password, then choose a new one.</p>
        <form onSubmit={handleSubmit}>
          <label htmlFor="current-password">Current password</label>
          <input
            id="current-password"
            type={showPasswords ? 'text' : 'password'}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
          <label htmlFor="new-password">New password</label>
          <input
            id="new-password"
            type={showPasswords ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
          />
          <label htmlFor="confirm-password">Confirm new password</label>
          <input
            id="confirm-password"
            type={showPasswords ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
          />
          <label className="show-password">
            <input
              type="checkbox"
              checked={showPasswords}
              onChange={(e) => setShowPasswords(e.target.checked)}
            />{' '}
            Show passwords
          </label>
          {feedback && (
            <p
              className={feedback.error ? 'admin-error' : 'admin-message'}
              role={feedback.error ? 'alert' : 'status'}
            >
              {feedback.text}
            </p>
          )}
          <button className="admin-primary" disabled={saving}>
            {saving ? 'Updating...' : 'Update password'}
          </button>
        </form>
      </div>
    </details>
  );
}

function ManagePackPrices({ token }: { token: string }) {
  const [packs, setPacks] = useState<PackageItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingLabel, setSavingLabel] = useState('');
  const [confirmLabel, setConfirmLabel] = useState('');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/packages')
      .then((res) => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then((data: PackageItem[]) => {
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
      const res = await fetch(`/api/admin/packages/${encodeURIComponent(pack.label)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ price_ngn: val }),
      });
      setSavingLabel('');
      if (!res.ok) {
        setErrorMsg('Could not save the price. Please try again.');
        return;
      }
      const updated = (await res.json()) as PackageItem;
      setPacks((prev) =>
        prev.map((p) => (p.label === pack.label ? { ...p, price_ngn: updated.price_ngn } : p))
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

function AdminSellDesk({ token }: { token: string }) {
  const [requests, setRequests] = useState<SellRequestRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [buyingOpen, setBuyingOpen] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);
  const [targetError, setTargetError] = useState('');
  const [targetState, setTargetState] = useState<BuyingTargetState | null>(null);
  const [targetInput, setTargetInput] = useState('5000');
  const [pendingCycleConfirm, setPendingCycleConfirm] = useState<null | 'save' | 'cycle'>(null);
  const [pendingAction, setPendingAction] = useState<{
    id: string;
    status: SellStatus;
  } | null>(null);

  async function loadSellDesk() {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/sell', {
        headers: { Authorization: `Bearer ${token}` },
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not load sell requests. Try refreshing.');
        return;
      }
      const data = (await res.json()) as {
        requests: SellRequestRecord[];
        target: BuyingTargetState;
      };
      setRequests(data.requests);
      setTargetState(data.target);
      setTargetInput(String(data.target.target_b));
      setBuyingOpen(data.target.buying_open);
    } catch {
      setLoading(false);
      setErrorMsg('Could not load sell requests. Try refreshing.');
    }
  }

  useEffect(() => {
    loadSellDesk();
  }, [token]);

  async function toggleBuying() {
    if (buyingOpen === null) return;
    setToggling(true);
    setTargetError('');
    try {
      const res = await fetch('/api/admin/sell/availability', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ open: !buyingOpen }),
      });
      setToggling(false);
      if (!res.ok) {
        setTargetError('Could not change buying status. Refresh the page and try again.');
        return;
      }
      const data = (await res.json()) as { buying_open: boolean };
      setBuyingOpen(data.buying_open);
    } catch {
      setToggling(false);
      setTargetError('Could not change buying status. Refresh the page and try again.');
    }
  }

  async function saveTarget(newCycle: boolean) {
    const val = Number(targetInput);
    if (!Number.isSafeInteger(val) || val < 300 || val > 1_000_000_000) {
      setTargetError('Enter a whole target between 300B and 1,000,000,000B.');
      setPendingCycleConfirm(null);
      return;
    }

    setPendingCycleConfirm(null);
    setToggling(true);
    setTargetError('');
    try {
      const res = await fetch('/api/admin/sell/target', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ target_b: val, new_cycle: newCycle }),
      });
      setToggling(false);
      if (!res.ok) {
        setTargetError('Could not save buying target.');
        return;
      }
      const data = (await res.json()) as BuyingTargetState;
      setTargetState(data);
      setTargetInput(String(data.target_b));
      setBuyingOpen(data.buying_open);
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
      const res = await fetch(`/api/admin/sell/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not update this request. Refresh and try again.');
        return;
      }
      setRequests((prev) => prev.map((r) => (r.id === item.id ? { ...r, status } : r)));
      setMessage('Sell request updated. No payout is sent automatically.');
      if (status === 'received') await loadSellDesk();
    } catch {
      setLoading(false);
      setErrorMsg('Could not update this request. Refresh and try again.');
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

      {targetError && (
        <p className="admin-error" role="alert">
          {targetError}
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
                    onClick={() => setPendingAction({ id: item.id, status: 'received' })}
                  >
                    Confirm game funds received
                  </button>
                )}
                {item.status === 'received' && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setPendingAction({ id: item.id, status: 'paid' })}
                  >
                    Mark payout sent
                  </button>
                )}
                {!['paid', 'cancelled', 'failed'].includes(item.status) && (
                  <>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => setPendingAction({ id: item.id, status: 'cancelled' })}
                    >
                      Cancel request
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => setPendingAction({ id: item.id, status: 'failed' })}
                    >
                      Mark failed
                    </button>
                  </>
                )}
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

function AdminPromoAndHistory({ token }: { token: string }) {
  const [claims, setClaims] = useState<PromoClaimRecord[]>([]);
  const [history, setHistory] = useState<TransactionHistoryRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingPromo, setPendingPromo] = useState<{
    id: string;
    status: 'delivered' | 'failed';
  } | null>(null);

  async function loadPromoHistory() {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/promo-history', {
        headers: { Authorization: `Bearer ${token}` },
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not load promotion claims or transaction history.');
        return;
      }
      const data = (await res.json()) as {
        claims: PromoClaimRecord[];
        history: TransactionHistoryRecord[];
      };
      setClaims(data.claims);
      setHistory(data.history);
    } catch {
      setLoading(false);
      setErrorMsg('Could not load promotion claims or transaction history.');
    }
  }

  useEffect(() => {
    loadPromoHistory();
  }, [token]);

  async function updatePromo(id: string, status: 'delivered' | 'failed') {
    setPendingPromo(null);
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/admin/promo/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not update this claim. Please refresh.');
        return;
      }
      await loadPromoHistory();
    } catch {
      setLoading(false);
      setErrorMsg('Could not update this claim. Please refresh.');
    }
  }

  return (
    <section className="admin-sells">
      <div className="admin-list-head">
        <div>
          <span className="admin-eyebrow">DAILY DROP</span>
          <h2>Promotion claims</h2>
          <p>
            Manually verify usernames and send 20M. Usernames are not verified by the site and can
            be impersonated. A claim does not send funds.
          </p>
        </div>
        <div className="admin-actions">
          <button type="button" onClick={loadPromoHistory} disabled={loading}>
            Refresh
          </button>
        </div>
      </div>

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

              {claim.status === 'pending' && (
                <div className="sell-admin-actions">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setPendingPromo({ id: claim.id, status: 'delivered' })}
                  >
                    Mark 20M sent
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setPendingPromo({ id: claim.id, status: 'failed' })}
                  >
                    Mark failed
                  </button>
                </div>
              )}

              {pendingPromo && pendingPromo.id === claim.id && (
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
                      onClick={() => updatePromo(claim.id, pendingPromo.status)}
                    >
                      Confirm
                    </button>
                    <button type="button" onClick={() => setPendingPromo(null)}>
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

function AdminSupportTickets({ token }: { token: string }) {
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, TicketStatus>>({});
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [message, setMessage] = useState('');

  async function loadTickets() {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/tickets', {
        headers: { Authorization: `Bearer ${token}` },
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not load support tickets.');
        return;
      }
      const data = (await res.json()) as SupportTicketRecord[];
      setTickets(data);
      setReplyDrafts(Object.fromEntries(data.map((t) => [t.id, t.admin_reply || ''])));
      setStatusDrafts(Object.fromEntries(data.map((t) => [t.id, t.status])));
    } catch {
      setLoading(false);
      setErrorMsg('Could not load support tickets.');
    }
  }

  useEffect(() => {
    loadTickets();
  }, [token]);

  async function saveTicket(ticket: SupportTicketRecord) {
    setLoading(true);
    setErrorMsg('');
    setMessage('');
    try {
      const res = await fetch(`/api/admin/tickets/${encodeURIComponent(ticket.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: statusDrafts[ticket.id] || ticket.status,
          admin_reply: replyDrafts[ticket.id] ?? '',
        }),
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not update support ticket.');
        return;
      }
      const updated = (await res.json()) as SupportTicketRecord;
      setTickets((prev) => prev.map((t) => (t.id === ticket.id ? updated : t)));
      setMessage('Support ticket updated.');
    } catch {
      setLoading(false);
      setErrorMsg('Could not update support ticket.');
    }
  }

  return (
    <section className="admin-sells" id="admin-tickets">
      <div className="admin-list-head">
        <div>
          <span className="admin-eyebrow">SUPPORT DESK</span>
          <h2>Support tickets</h2>
          <p>Review player tickets, update their status, and post a reply visible via ticket lookup.</p>
        </div>
        <div className="admin-actions">
          <button type="button" onClick={loadTickets} disabled={loading}>
            <RefreshCw size={16} /> Refresh
          </button>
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
            <article className="admin-order" key={ticket.id}>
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
                  <strong>{ticket.contact}</strong>
                </div>
                <div>
                  <small>RELATED REF</small>
                  <strong>{ticket.reference || 'Not provided'}</strong>
                </div>
                <div className="order-id">
                  <small>TICKET ID</small>
                  <strong>{ticket.id}</strong>
                </div>
                <div className="order-id">
                  <small>MESSAGE</small>
                  <strong>{ticket.message}</strong>
                </div>
              </div>

              <div className="admin-ticket-reply">
                <label>
                  Reply to player
                  <textarea
                    className="ticket-textarea"
                    rows={2}
                    value={replyDrafts[ticket.id] ?? ''}
                    onChange={(e) =>
                      setReplyDrafts({ ...replyDrafts, [ticket.id]: e.target.value })
                    }
                    placeholder="Write a response the player can see when checking their ticket..."
                  />
                </label>

                <div className="order-footer">
                  <label>
                    Status{' '}
                    <select
                      value={statusDrafts[ticket.id] || ticket.status}
                      disabled={loading}
                      onChange={(e) =>
                        setStatusDrafts({
                          ...statusDrafts,
                          [ticket.id]: e.target.value as TicketStatus,
                        })
                      }
                    >
                      {Object.entries(ADMIN_TICKET_STATUS_LABELS).map(([k, label]) => (
                        <option value={k} key={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="admin-save-ticket"
                    disabled={loading}
                    onClick={() => saveTicket(ticket)}
                  >
                    Save reply & status
                  </button>
                </div>
              </div>
            </article>
          ))
        ) : (
          <p className="admin-empty">{loading ? 'Loading tickets...' : 'No support tickets yet.'}</p>
        )}
      </div>
    </section>
  );
}

interface AdminPageProps {
  onNavigate: (path: string) => void;
}

export function AdminPage({ onNavigate }: AdminPageProps) {
  const [token, setToken] = useState<string>(getStoredToken);
  const [checking, setChecking] = useState<boolean>(!!getStoredToken());
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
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

  useEffect(() => {
    if (!token) {
      setChecking(false);
      return;
    }
    let active = true;
    setChecking(true);
    fetch('/api/admin/session', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          saveStoredToken('', false);
          setToken('');
        }
        setChecking(false);
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function loadOrders(query = activeSearch, authToken = token) {
    if (!authToken) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const url = query
        ? `/api/admin/orders?q=${encodeURIComponent(query)}`
        : '/api/admin/orders';
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not load orders. Try refreshing.');
        return;
      }
      const data = (await res.json()) as OrderRecord[];
      setOrders(data);
    } catch {
      setLoading(false);
      setErrorMsg('Could not load orders. Try refreshing.');
    }
  }

  useEffect(() => {
    if (token && !checking) {
      loadOrders(activeSearch, token);
    }
  }, [token, checking]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailInput.trim(),
          password: passwordInput,
          rememberMe,
        }),
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not sign in. Check your email and password.');
        setPasswordInput('');
        return;
      }
      const data = (await res.json()) as { token: string; email: string };
      saveStoredToken(data.token, rememberMe);
      setToken(data.token);
      setPasswordInput('');
    } catch {
      setLoading(false);
      setErrorMsg('Could not sign in. Check your email and password.');
    }
  }

  async function applyOrderStatus(order: OrderRecord, status: OrderStatus) {
    setPendingOrderChange(null);
    setLoading(true);
    setErrorMsg('');
    setMessage('');
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      setLoading(false);
      if (!res.ok) {
        setErrorMsg('Could not update the order. Please refresh and try again.');
        return;
      }
      const updated = (await res.json()) as { id: string; status: OrderStatus };
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: updated.status } : o))
      );
      setMessage('Order status updated.');
    } catch {
      setLoading(false);
      setErrorMsg('Could not update the order. Please refresh and try again.');
    }
  }

  function handleSelectOrderStatus(order: OrderRecord, nextStatus: OrderStatus) {
    if (nextStatus === order.status) return;
    if (nextStatus === 'paid' || nextStatus === 'delivered') {
      setPendingOrderChange({ order, status: nextStatus });
    } else {
      applyOrderStatus(order, nextStatus);
    }
  }

  async function handleLogout() {
    setLoading(true);
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // ignore
    }
    saveStoredToken('', false);
    setToken('');
    setOrders([]);
    setPasswordInput('');
    setShowPassword(false);
    setRememberMe(false);
    setSearchDraft('');
    setActiveSearch('');
    setStatusFilter('all');
    setLoading(false);
  }

  const visibleOrders =
    statusFilter === 'all' ? orders : orders.filter((o) => o.status === statusFilter);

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
      ) : token ? (
        <main className="admin-content">
          <div className="admin-title-row">
            <div>
              <span className="admin-eyebrow">YOUR SHOP, IN ONE PLACE</span>
              <h1>
                Orders desk <span>✳</span>
              </h1>
              <p>Review payments and keep track of deliveries.</p>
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

          <PasswordSettings token={token} />
          <ManagePackPrices token={token} />
          <AdminSellDesk token={token} />
          <AdminSupportTickets token={token} />
          <AdminPromoAndHistory token={token} />

          <div className="admin-warning">
            <strong>Check Kuda Bank first.</strong> An order is not proof of payment. Verify the amount
            and sender in Kuda Bank before marking it paid or sending game funds.
          </div>

          <div className="admin-stats">
            <div>
              <span>ORDERS LOADED</span>
              <strong>{orders.length}</strong>
              <small>Most recent 500 orders</small>
            </div>
            <div>
              <span>NEEDS REVIEW</span>
              <strong>{orders.filter((o) => o.status === 'pending_review').length}</strong>
              <small>Check these payments</small>
            </div>
            <div>
              <span>READY TO SEND</span>
              <strong>{orders.filter((o) => o.status === 'paid').length}</strong>
              <small>Payment marked confirmed</small>
            </div>
            <div>
              <span>DELIVERED</span>
              <strong>{orders.filter((o) => o.status === 'delivered').length}</strong>
              <small>Marked as sent</small>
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
                    loadOrders('');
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
            {loading && !orders.length ? (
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
                      <>
                        <span>Update after checking payment or delivery.</span>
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
                      </>
                    )}
                  </div>

                  {pendingOrderChange && pendingOrderChange.order.id === order.id && (
                    <div className="inline-confirm">
                      <p>
                        {pendingOrderChange.status === 'paid'
                          ? 'Have you verified this exact payment in Kuda Bank?'
                          : 'Have you sent the game funds to this player?'}
                      </p>
                      <div className="inline-confirm-actions">
                        <button
                          type="button"
                          className="confirm-yes"
                          onClick={() =>
                            applyOrderStatus(order, pendingOrderChange.status)
                          }
                        >
                          Confirm
                        </button>
                        <button type="button" onClick={() => setPendingOrderChange(null)}>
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
            <p>Sign in to review orders and keep track of deliveries.</p>

            <form onSubmit={handleLogin}>
              <label>
                Email address
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  required
                  autoComplete="username"
                  placeholder="you@example.com"
                />
              </label>

              <label htmlFor="login-password">Password</label>
              <div className="password-input">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="Your password"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>

              <label className="remember-me">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>
                  Remember me <small>Stay signed in on this browser</small>
                </span>
              </label>

              {errorMsg && (
                <p className="admin-error" role="alert">
                  {errorMsg}
                </p>
              )}

              <button disabled={loading} className="admin-primary">
                {loading ? 'Signing in...' : 'Sign in to admin'}
              </button>
            </form>

            <div className="admin-login-foot">
              <ShieldCheck size={16} />
              <small>Only approved accounts can access this page.</small>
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
                Your little corner of Lagos Life. Keep an eye on every order and get back to the
                game.
              </p>
            </div>
            <div className="welcome-list">
              <div>
                <span className="welcome-icon">
                  <ClipboardList size={18} />
                </span>
                <div>
                  <strong>See new orders</strong>
                  <small>All the details, in one place</small>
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
