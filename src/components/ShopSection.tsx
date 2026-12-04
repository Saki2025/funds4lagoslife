import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, Lock } from 'lucide-react';
import {
  BANK_ACCOUNT_NAME,
  BANK_ACCOUNT_NUMBER,
  BANK_NAME,
  buildWhatsAppUrl,
  cleanUsername,
  formatNgn,
  USERNAME_REGEX,
  WHATSAPP_NUMBER,
} from '../lib/constants';
import { CheckoutQuote, PackageItem } from '../lib/types';

const STORAGE_KEY = 'funds_checkout';

interface StoredCheckout {
  quote: CheckoutQuote;
  username: string;
}

function loadStoredCheckout(): StoredCheckout | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
    if (raw?.quote?.quote_id && raw?.username) return raw as StoredCheckout;
    return null;
  } catch {
    return null;
  }
}

function saveStoredCheckout(val: StoredCheckout | null) {
  try {
    if (val) {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(val));
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

interface ShopSectionProps {
  onNavigate: (path: string) => void;
}

export function ShopSection({ onNavigate }: ShopSectionProps) {
  const [initialCheckout] = useState<StoredCheckout | null>(loadStoredCheckout);
  const [selectedPack, setSelectedPack] = useState<string>(
    initialCheckout?.quote.package_label || '120B'
  );
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [loadError, setLoadError] = useState('');
  const [quote, setQuote] = useState<CheckoutQuote | null>(initialCheckout?.quote || null);

  const [username, setUsername] = useState(initialCheckout?.username || '');
  const [senderName, setSenderName] = useState('');
  const [transferRef, setTransferRef] = useState('');
  const [step, setStep] = useState<'choose' | 'pay' | 'success'>(
    initialCheckout ? 'pay' : 'choose'
  );
  const [orderId, setOrderId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);
  const [confirmBack, setConfirmBack] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/packages')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load');
        return res.json();
      })
      .then((data: PackageItem[]) => {
        if (active) setPackages(data);
      })
      .catch(() => {
        if (active) setLoadError('Could not load pack prices. Please refresh the page.');
      });
    return () => {
      active = false;
    };
  }, []);

  const activePack = quote
    ? { label: quote.package_label, price_ngn: quote.price_ngn }
    : packages.find((p) => p.label === selectedPack);

  const cleanedUser = cleanUsername(username);

  const whatsappSummary = `Hello, I just placed an order on Funds4LagosLife.\nOrder ID: ${orderId}\nLagos Life username: @${cleanedUser}\nPack: ${
    activePack?.label || ''
  } game funds\nAmount: ${activePack ? formatNgn(activePack.price_ngn) : ''}\nSender name: ${senderName.trim()}${
    transferRef.trim() ? `\nTransfer reference: ${transferRef.trim()}` : ''
  }\nPlease review my payment.`;

  async function handleStartCheckout(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    if (!USERNAME_REGEX.test(cleanedUser)) {
      setErrorMsg(
        'Enter a valid Lagos Life username, 2 to 39 letters, numbers, underscores or dots.'
      );
      return;
    }
    if (!activePack) {
      setErrorMsg('The shop is not taking orders yet. Please try again later.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanedUser,
          package_label: selectedPack,
        }),
      });
      setSubmitting(false);
      if (!res.ok) {
        setErrorMsg('Could not start checkout. Please try again shortly.');
        return;
      }
      const createdQuote = (await res.json()) as CheckoutQuote;
      setQuote(createdQuote);
      saveStoredCheckout({ quote: createdQuote, username: cleanedUser });
      setConfirmBack(false);
      setStep('pay');
    } catch {
      setSubmitting(false);
      setErrorMsg('Could not start checkout. Please try again shortly.');
    }
  }

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    if (senderName.trim().length < 2) {
      setErrorMsg('Please enter the name on the sending account.');
      return;
    }
    if (!quote) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quote_id: quote.quote_id,
          sender_name: senderName.trim(),
          transfer_reference: transferRef.trim() || null,
        }),
      });
      setSubmitting(false);
      if (!res.ok) {
        setErrorMsg(
          'We could not submit your order. Please retry or contact support with your order reference.'
        );
        return;
      }
      const data = (await res.json()) as { order_id: string };
      setOrderId(data.order_id);
      saveStoredCheckout(null);
      setStep('success');
    } catch {
      setSubmitting(false);
      setErrorMsg(
        'We could not submit your order. Please retry or contact support with your order reference.'
      );
    }
  }

  async function copyReference() {
    if (!quote) return;
    try {
      await navigator.clipboard.writeText(quote.quote_id);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      setErrorMsg('Please copy the order reference manually.');
    }
  }

  async function copyAccount() {
    try {
      await navigator.clipboard.writeText(BANK_ACCOUNT_NUMBER);
      setCopiedAccount(true);
      setTimeout(() => setCopiedAccount(false), 2000);
    } catch {
      setErrorMsg('Copy the account number manually.');
    }
  }

  function handleBackToPacks() {
    setConfirmBack(false);
    setStep('choose');
    setQuote(null);
    saveStoredCheckout(null);
    setErrorMsg('');
  }

  return (
    <section className="shop-section" id="rates">
      <div className="wrap shop-layout">
        <div className="shop-intro">
          <div className="eyebrow muted">LET’S GET STARTED</div>
          <h2>
            Pick a pack.
            <br />
            <em>Let’s go!</em>
          </h2>
          <p>Small top up or big plans? Choose the amount that works for you.</p>
          <a className="sell-jump" href="#sell">
            Have funds to sell? Go to the sell desk →
          </a>

          <div className="side-note">
            <span>✳</span>
            <div>
              <strong>Good to know</strong>
              <p>
                These are game funds, not real money. Orders are reviewed and delivered manually.
              </p>
            </div>
          </div>

          <div className="scribble">
            More funds,
            <br />
            <span>more fun ✨</span>
          </div>
        </div>

        <div className="order-card">
          <div className="card-top">
            <div>
              <span className="card-kicker">YOUR TOP UP</span>
              <h3>Get your game funds</h3>
            </div>
            <span className="card-number">₦ NGN</span>
          </div>

          {step === 'choose' && (
            <form onSubmit={handleStartCheckout}>
              {loadError && (
                <p className="error" role="alert">
                  {loadError}
                </p>
              )}

              <div className="field-heading">
                <span className="number">1</span>
                <div>
                  <strong>Your Lagos Life username</strong>
                  <small>Where should we send your funds?</small>
                </div>
              </div>

              <div className="username-wrap">
                <span>@</span>
                <input
                  aria-label="Lagos Life username"
                  placeholder="yourusername"
                  value={username}
                  maxLength={40}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="off"
                />
              </div>

              <div className="field-heading second">
                <span className="number">2</span>
                <div>
                  <strong>Pick a pack</strong>
                  <small>Choose what feels right for you.</small>
                </div>
                <span className="currency">NGN ₦</span>
              </div>

              <div className="pack-grid">
                {packages.map((pack) => {
                  const isSelected = selectedPack === pack.label;
                  return (
                    <button
                      type="button"
                      key={pack.label}
                      className={`pack ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedPack(pack.label)}
                      aria-pressed={isSelected}
                    >
                      {pack.popular && <span className="popular">POPULAR</span>}
                      <span className="radio">{isSelected && <Check size={12} />}</span>
                      <strong>{pack.label}</strong>
                      <span className="game-label">GAME FUNDS</span>
                      <span className="pack-bottom">
                        <b>{formatNgn(pack.price_ngn)}</b>
                        <small>{pack.description}</small>
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                className="button order-button"
                type="submit"
                disabled={submitting || !activePack}
              >
                {submitting
                  ? 'Starting checkout...'
                  : packages.length
                  ? 'Continue to payment'
                  : 'Loading prices...'}{' '}
                <ArrowRight size={18} />
              </button>

              {errorMsg && (
                <p className="error" role="alert">
                  {errorMsg}
                </p>
              )}

              <div className="secure">
                <Lock size={14} /> Manual payment verification. No game password needed.
              </div>
            </form>
          )}

          {step === 'pay' && quote && activePack && (
            <form onSubmit={handleSubmitOrder}>
              <button
                type="button"
                className="back"
                onClick={() => setConfirmBack((prev) => !prev)}
              >
                ← Back to packs
              </button>

              {confirmBack && (
                <div className="inline-confirm" role="alert">
                  <p>
                    If you have already paid, save your order reference and contact support before
                    changing packs. Go back?
                  </p>
                  <div className="inline-confirm-actions">
                    <button type="button" className="confirm-yes" onClick={handleBackToPacks}>
                      Yes, go back
                    </button>
                    <button type="button" onClick={() => setConfirmBack(false)}>
                      Stay here
                    </button>
                  </div>
                </div>
              )}

              <div className="pay-summary">
                <span>YOUR ORDER</span>
                <strong>
                  {activePack.label} game funds <b>{formatNgn(activePack.price_ngn)}</b>
                </strong>
                <small>For @{cleanedUser}</small>
              </div>

              <div className="quote-reference">
                <small>YOUR ORDER REFERENCE</small>
                <strong>{quote.quote_id}</strong>
                <button type="button" className="copy quote-copy" onClick={copyReference}>
                  <Copy size={14} /> {copiedRef ? 'Copied' : 'Copy reference'}
                </button>
                <span>
                  Save this before paying. Keep it private and use it to track your order or contact
                  support.
                </span>
              </div>

              <p className="pay-copy">
                Payments are reviewed and game funds are sent manually. Crediting usually takes 30
                seconds to 2 minutes after payment is confirmed.{' '}
                <a
                  className="support-link"
                  href="/refund-policy"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/refund-policy');
                  }}
                >
                  Read the refund policy ↗
                </a>{' '}
                or{' '}
                <a
                  className="support-link"
                  href={buildWhatsAppUrl(`Hello, I need help with order ${quote.quote_id}.`)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Ask on WhatsApp before paying ↗
                </a>
              </p>

              <h4>Transfer exactly {formatNgn(activePack.price_ngn)}</h4>
              <p className="pay-copy">
                Make a bank transfer to the Kuda Bank account below. Then share the sender details so we
                can match your payment.
              </p>

              <div className="bank-box">
                <div>
                  <small>BANK</small>
                  <strong>{BANK_NAME}</strong>
                </div>
                <div>
                  <small>ACCOUNT NUMBER</small>
                  <strong>{BANK_ACCOUNT_NUMBER}</strong>
                </div>
                <div>
                  <small>ACCOUNT NAME</small>
                  <strong>{BANK_ACCOUNT_NAME}</strong>
                </div>
                <button type="button" onClick={copyAccount} className="copy">
                  <Copy size={15} /> {copiedAccount ? 'Copied' : 'Copy number'}
                </button>
              </div>

              <label className="input-label">
                Sender account name
                <input
                  required
                  maxLength={100}
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Name on the account you paid from"
                />
              </label>

              <label className="input-label">
                Transfer reference <span>Optional</span>
                <input
                  maxLength={100}
                  value={transferRef}
                  onChange={(e) => setTransferRef(e.target.value)}
                  placeholder="Transaction or session ID"
                />
              </label>

              <button type="submit" className="button order-button" disabled={submitting}>
                {submitting ? 'Submitting...' : 'I have made the transfer'}{' '}
                <ArrowRight size={18} />
              </button>

              {errorMsg && (
                <p className="error" role="alert">
                  {errorMsg}
                </p>
              )}

              <div className="secure">
                <Lock size={14} /> Your payment is not confirmed until we review it.
              </div>
            </form>
          )}

          {step === 'success' && (
            <div className="success">
              <span className="success-icon">
                <Check size={26} />
              </span>
              <h3>You're on our list.</h3>
              <p>
                Your order has been submitted for manual payment review. After we confirm the
                transfer, crediting usually takes 30 seconds to 2 minutes.
              </p>

              <div className="receipt">
                <small>YOUR ORDER REFERENCE</small>
                <strong>{orderId}</strong>
                <span>Save this reference for any follow up.</span>
              </div>

              {WHATSAPP_NUMBER ? (
                <div className="whatsapp-step">
                  <strong>One more thing</strong>
                  <p>
                    Send your order details on WhatsApp so we can find your payment. Tap the button,
                    then press send in WhatsApp.
                  </p>
                  <a
                    className="button whatsapp-button"
                    href={buildWhatsAppUrl(whatsappSummary)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Send order on WhatsApp <ArrowRight size={18} />
                  </a>
                  <small>
                    Your order is already saved. Sending this message does not confirm payment.
                  </small>
                </div>
              ) : (
                <p className="whatsapp-unavailable">
                  WhatsApp contact is not set up yet. Your order is saved for manual review.
                </p>
              )}

              <button
                type="button"
                className="button order-button"
                onClick={() => {
                  setStep('choose');
                  setQuote(null);
                  setUsername('');
                  setSenderName('');
                  setTransferRef('');
                }}
              >
                Back to the shop <ArrowRight size={18} />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
