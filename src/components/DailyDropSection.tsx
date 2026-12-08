import React, { useEffect, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { cleanUsername, USERNAME_REGEX } from '../lib/constants';
import { claimDailyDrop, fetchPromoAvailability } from '../lib/firestoreApi';
import { PromoAvailability } from '../lib/types';

function formatWatHour(hour: number): string {
  const h = ((Math.trunc(hour) % 24) + 24) % 24;
  if (h === 0) return '12 am';
  if (h === 12) return '12 pm';
  return h > 12 ? `${h - 12} pm` : `${h} am`;
}

export function DailyDropSection() {
  const [availability, setAvailability] = useState<PromoAvailability | null>(null);
  const [username, setUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [offline, setOffline] = useState(false);

  async function loadAvailability() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setOffline(true);
      return;
    }
    try {
      const data = await fetchPromoAvailability();
      setOffline(false);
      setAvailability(data);
    } catch (err) {
      if (err instanceof Error && err.message === 'CLIENT_OFFLINE') {
        setOffline(true);
        return;
      }
      setAvailability((prev) => prev);
    }
  }

  useEffect(() => {
    loadAvailability();
    const handleReconnect = () => {
      if (document.visibilityState !== 'hidden') {
        loadAvailability();
      }
    };
    window.addEventListener('online', handleReconnect);
    window.addEventListener('focus', handleReconnect);
    document.addEventListener('visibilitychange', handleReconnect);
    return () => {
      window.removeEventListener('online', handleReconnect);
      window.removeEventListener('focus', handleReconnect);
      document.removeEventListener('visibilitychange', handleReconnect);
    };
  }, []);

  async function handleClaim(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleaned = cleanUsername(username);
    if (!USERNAME_REGEX.test(cleaned)) {
      setErrorMsg('Enter a valid Lagos Life username.');
      return;
    }

    setSubmitting(true);
    try {
      const claimId = await claimDailyDrop(cleaned);
      setSubmitting(false);
      setSuccessMsg(
        `Your spot is recorded for @${cleaned}. Save your claim reference: ${claimId}. Delivery is reviewed and sent manually.`
      );
      setUsername('');
      loadAvailability();
    } catch (err) {
      setSubmitting(false);
      const code = err instanceof Error ? err.message : '';
      if (code === 'ALREADY_CLAIMED') {
        setErrorMsg('This username has already claimed today.');
      } else if (code === 'DROP_FULL') {
        setErrorMsg('All spots for this drop are taken.');
      } else if (code === 'DROP_CLOSED') {
        setErrorMsg('Daily Drop is currently closed by the shop.');
      } else if (code === 'DROP_NOT_OPEN') {
        setErrorMsg('The next drop has not opened yet.');
      } else {
        setErrorMsg(
          'Could not confirm your claim. Before trying again, contact support to check whether it was recorded.'
        );
      }
      loadAvailability();
    }
  }

  const drop1Hour = availability?.promo_drop1_hour ?? 9;
  const drop2Hour = availability?.promo_drop2_hour ?? 18;
  const scheduleSummary =
    drop1Hour === drop2Hour
      ? `Five players at ${formatWatHour(drop1Hour)}, Nigeria time. One claim per username each day.`
      : `Five players at ${formatWatHour(drop1Hour)} and five at ${formatWatHour(drop2Hour)}, Nigeria time. One claim per username each day.`;

  const nextDropFormatted = availability?.next_drop
    ? new Date(availability.next_drop).toLocaleString('en-NG', {
        timeZone: 'Africa/Lagos',
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';

  const isPromoClosed = availability ? !availability.promo_open : false;
  const canClaim = Boolean(availability && availability.promo_open && availability.spots_left > 0);
  const hasCustomFutureDrop = Boolean(
    availability?.promo_next_drop_at && Date.parse(availability.promo_next_drop_at) > Date.now()
  );

  return (
    <section className="promo-section wrap" id="free-drop">
      <div className="promo-card">
        <div>
          <span className="eyebrow">
            <Sparkles size={15} /> THE DAILY DROP
          </span>
          <h2>20M on us.</h2>
          <p>{scheduleSummary}</p>
          <p>
            First come, first served. We manually review usernames and send game funds. A claim does
            not verify account ownership. Never share your password.
          </p>
        </div>

        <div className="promo-action">
          <strong>
            {!availability
              ? offline
                ? 'Offline — reconnect to check availability.'
                : 'Checking availability...'
              : isPromoClosed
              ? 'Daily Drop is closed right now.'
              : availability.drop_no === 0
              ? `The next drop opens at ${formatWatHour(drop1Hour)}.`
              : availability.spots_left > 0
              ? `${availability.spots_left} of 5 spots left`
              : 'This drop is full.'}
          </strong>
          {isPromoClosed ? (
            hasCustomFutureDrop && nextDropFormatted ? (
              <small>Next drop: {nextDropFormatted} WAT</small>
            ) : (
              <small>Paused by the shop. Check back when the drop reopens.</small>
            )
          ) : availability?.promo_force_open ? (
            <small>Open manually right now · 5 spots per round</small>
          ) : (
            nextDropFormatted && <small>Next drop: {nextDropFormatted} WAT</small>
          )}

          <form onSubmit={handleClaim}>
            <label htmlFor="promo-username">Lagos Life username</label>
            <input
              id="promo-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Your game username"
              maxLength={40}
              required
              disabled={isPromoClosed}
              autoComplete="off"
            />
            <button className="button primary" disabled={submitting || !canClaim}>
              {submitting ? 'Claiming...' : isPromoClosed ? 'Drop closed' : 'Claim 20M'}{' '}
              <ArrowRight size={16} />
            </button>
          </form>

          {errorMsg && (
            <p className="error" role="alert">
              {errorMsg}
            </p>
          )}
          {successMsg && (
            <p className="promo-message" role="status">
              {successMsg}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
