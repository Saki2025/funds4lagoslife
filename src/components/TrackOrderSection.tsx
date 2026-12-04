import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { formatNgn, ORDER_STATUS_LABELS, UUID_REGEX } from '../lib/constants';
import { OrderStatus } from '../lib/types';

interface TrackResult {
  status: OrderStatus;
  package_label: string;
  price_ngn: number;
}

export function TrackOrderSection() {
  const [reference, setReference] = useState('');
  const [result, setResult] = useState<TrackResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleCheck(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    setErrorMsg('');

    const trimmed = reference.trim();
    if (!UUID_REGEX.test(trimmed)) {
      setErrorMsg('Enter the full order reference from checkout.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(trimmed)}`);
      setLoading(false);
      if (res.status === 404) {
        setErrorMsg('No order found. Check the reference and try again.');
        return;
      }
      if (!res.ok) {
        setErrorMsg('Could not check this order. Please try again.');
        return;
      }
      const data = (await res.json()) as TrackResult;
      setResult(data);
    } catch {
      setLoading(false);
      setErrorMsg('Could not check this order. Please try again.');
    }
  }

  return (
    <section className="tracking-section wrap" id="track">
      <div className="tracking-card">
        <div>
          <span className="eyebrow">CHECK YOUR ORDER</span>
          <h2>Where are my funds?</h2>
          <p>
            Enter the order reference you saved at checkout. Keep it private, anyone with it can see
            the order status.
          </p>
        </div>

        <form onSubmit={handleCheck}>
          <label htmlFor="tracking-reference">Order reference</label>
          <div className="tracking-row">
            <input
              id="tracking-reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Paste your order reference"
              autoComplete="off"
              required
            />
            <button className="button primary" disabled={loading}>
              {loading ? 'Checking...' : 'Check status'} <ArrowRight size={17} />
            </button>
          </div>

          {errorMsg && (
            <p className="error" role="alert">
              {errorMsg}
            </p>
          )}

          {result && (
            <div className="tracking-result" role="status">
              <small>ORDER STATUS</small>
              <strong>{ORDER_STATUS_LABELS[result.status] || 'Please contact support'}</strong>
              <span>
                {result.package_label} game funds · {formatNgn(result.price_ngn)}
              </span>
              {result.status === 'awaiting_transfer' && (
                <span>
                  If you have paid but have not submitted your sender details, contact support with
                  this reference.
                </span>
              )}
            </div>
          )}
        </form>
      </div>
    </section>
  );
}
