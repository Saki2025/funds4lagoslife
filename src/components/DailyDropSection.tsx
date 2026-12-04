import React, { useEffect, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { cleanUsername, USERNAME_REGEX } from '../lib/constants';
import { PromoAvailability } from '../lib/types';

export function DailyDropSection() {
  const [availability, setAvailability] = useState<PromoAvailability | null>(null);
  const [username, setUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  async function loadAvailability() {
    try {
      const res = await fetch('/api/promo/availability');
      if (!res.ok) {
        setAvailability(null);
        return;
      }
      const data = (await res.json()) as PromoAvailability;
      setAvailability(data);
    } catch {
      setAvailability(null);
    }
  }

  useEffect(() => {
    loadAvailability();
    const timer = setInterval(loadAvailability, 20000);
    return () => clearInterval(timer);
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
      const res = await fetch('/api/promo/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleaned }),
      });
      const data = await res.json();
      setSubmitting(false);

      if (!res.ok) {
        if (data.error === 'ALREADY_CLAIMED') {
          setErrorMsg('This username has already claimed today.');
        } else if (data.error === 'DROP_FULL') {
          setErrorMsg('All spots for this drop are taken.');
        } else if (data.error === 'DROP_NOT_OPEN') {
          setErrorMsg('The next drop has not opened yet.');
        } else {
          setErrorMsg(
            'Could not confirm your claim. Before trying again, contact support to check whether it was recorded.'
          );
        }
      } else {
        setSuccessMsg(
          `Your spot is recorded for @${cleaned}. Save your claim reference: ${data.claim_id}. Delivery is reviewed and sent manually.`
        );
        setUsername('');
      }
      loadAvailability();
    } catch {
      setSubmitting(false);
      setErrorMsg(
        'Could not confirm your claim. Before trying again, contact support to check whether it was recorded.'
      );
    }
  }

  const nextDropFormatted = availability?.next_drop
    ? new Date(availability.next_drop).toLocaleString('en-NG', {
        timeZone: 'Africa/Lagos',
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';

  return (
    <section className="promo-section wrap" id="free-drop">
      <div className="promo-card">
        <div>
          <span className="eyebrow">
            <Sparkles size={15} /> THE DAILY DROP
          </span>
          <h2>20M on us.</h2>
          <p>Five players at 9 am and five at 6 pm, Nigeria time. One claim per username each day.</p>
          <p>
            First come, first served. We manually review usernames and send game funds. A claim does
            not verify account ownership. Never share your password.
          </p>
        </div>

        <div className="promo-action">
          <strong>
            {availability
              ? availability.drop_no === 0
                ? 'The next drop opens at 9 am.'
                : availability.spots_left > 0
                ? `${availability.spots_left} of 5 spots left`
                : 'This drop is full.'
              : 'Checking availability...'}
          </strong>
          {nextDropFormatted && <small>Next drop: {nextDropFormatted} WAT</small>}

          <form onSubmit={handleClaim}>
            <label htmlFor="promo-username">Lagos Life username</label>
            <input
              id="promo-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Your game username"
              maxLength={40}
              required
              autoComplete="off"
            />
            <button
              className="button primary"
              disabled={submitting || !availability || !availability.spots_left}
            >
              {submitting ? 'Claiming...' : 'Claim 20M'} <ArrowRight size={16} />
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
