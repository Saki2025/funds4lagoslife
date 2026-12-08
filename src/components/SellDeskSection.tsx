import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Copy, MessageCircle, Search } from 'lucide-react';
import {
  buildWhatsAppUrl,
  cleanUsername,
  formatKobo,
  formatNgn,
  NIGERIAN_BANKS,
  SELL_RECIPIENT_HANDLE,
  SELL_STATUS_LABELS,
  USERNAME_REGEX,
  UUID_REGEX,
} from '../lib/constants';
import {
  createSellRequest,
  fetchStorefrontConfig,
  lookupSellStatus,
  markSellTransferSent,
} from '../lib/firestoreApi';
import { SellConfigState, SellRequestRecord } from '../lib/types';

const SELL_STORAGE_KEY = 'funds_sell_reference';

function getStoredSellRef(): string {
  try {
    return sessionStorage.getItem(SELL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredSellRef(ref: string) {
  try {
    if (ref) sessionStorage.setItem(SELL_STORAGE_KEY, ref);
    else sessionStorage.removeItem(SELL_STORAGE_KEY);
  } catch {
    // ignore
  }
}

const BASE_QUICK_AMOUNTS = [300, 500, 1000, 2000, 3000];

export function SellDeskSection() {
  const [username, setUsername] = useState('');
  const [amountInput, setAmountInput] = useState('300');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [confirmedDetails, setConfirmedDetails] = useState(false);

  const [activeSell, setActiveSell] = useState<Pick<
    SellRequestRecord,
    'id' | 'status' | 'amount_b' | 'payout_kobo'
  > | null>(null);
  const [sellRef, setSellRef] = useState(getStoredSellRef);
  const [lookupInput, setLookupInput] = useState(getStoredSellRef);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  const [sellConfig, setSellConfig] = useState<SellConfigState | null>(null);
  const [availabilityError, setAvailabilityError] = useState(false);
  const [bankDropdownOpen, setBankDropdownOpen] = useState(false);

  const bankPickerRef = useRef<HTMLDivElement>(null);
  const refIdRef = useRef(getStoredSellRef());
  const reqSeqRef = useRef(0);
  const hasEditedAmountRef = useRef(false);

  const buyingOpen = sellConfig ? sellConfig.buying_open : null;
  const ratePer1T = sellConfig?.rate_ngn_per_1t ?? 2500;
  const minAmountB = sellConfig?.min_amount_b ?? 300;
  const recipientHandle = sellConfig?.recipient_handle || SELL_RECIPIENT_HANDLE;
  const statusNote = sellConfig?.status_note || '';
  const minPayoutKobo = Math.round((minAmountB * ratePer1T) / 10);

  const quickAmounts = Array.from(
    new Set([minAmountB, ...BASE_QUICK_AMOUNTS.filter((amt) => amt >= minAmountB)])
  )
    .sort((a, b) => a - b)
    .slice(0, 5);

  const filteredBanks = NIGERIAN_BANKS.filter((bank) =>
    bank.toLowerCase().includes(bankName.trim().toLowerCase())
  );

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (bankPickerRef.current && !bankPickerRef.current.contains(e.target as Node)) {
        setBankDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const parsedAmount = Number(amountInput);
  const validAmount =
    Number.isInteger(parsedAmount) && parsedAmount >= minAmountB && parsedAmount <= 1_000_000;
  const estimatedPayoutKobo = validAmount ? Math.round((parsedAmount * ratePer1T) / 10) : 0;

  async function lookupSellRequest(refId: string, silent = false) {
    const trimmed = refId.trim();
    if (!UUID_REGEX.test(trimmed)) {
      if (!silent) setErrorMsg('Enter your full sell reference.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const data = await lookupSellStatus(trimmed);
      setLoading(false);
      if (!data) {
        if (!silent) {
          setErrorMsg('No sell request found for that reference.');
        }
        return;
      }
      setActiveSell(data);
      setSellRef(trimmed);
      setLookupInput(trimmed);
      refIdRef.current = trimmed;
      setStoredSellRef(trimmed);
    } catch {
      setLoading(false);
      if (!silent) setErrorMsg('Could not check your request. Try again.');
    }
  }

  useEffect(() => {
    const stored = getStoredSellRef();
    if (stored) {
      lookupSellRequest(stored, true);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    async function fetchAvailability() {
      const seq = ++reqSeqRef.current;
      try {
        const data = await fetchStorefrontConfig();
        if (!mounted || seq !== reqSeqRef.current) return;
        setSellConfig(data);
        setAvailabilityError(false);
        if (!hasEditedAmountRef.current) {
          setAmountInput(String(data.min_amount_b));
        }
      } catch {
        if (!mounted || seq !== reqSeqRef.current) return;
        setSellConfig(null);
        setAvailabilityError(true);
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') fetchAvailability();
    };
    fetchAvailability();
    const timer = setInterval(fetchAvailability, 20000);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      mounted = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  async function handleCreateSell(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');

    const cleaned = cleanUsername(username);
    if (!USERNAME_REGEX.test(cleaned)) {
      setErrorMsg('Enter a valid Lagos Life username.');
      return;
    }
    if (!validAmount) {
      setErrorMsg(
        `Enter a whole number between ${minAmountB.toLocaleString('en-NG')}B and 1,000,000B.`
      );
      return;
    }
    if (!/^[0-9]{10}$/.test(accountNumber) || accountNumber !== confirmAccountNumber) {
      setErrorMsg('Enter the same 10 digit account number in both fields.');
      return;
    }
    if (bankName.trim().length < 2 || accountName.trim().length < 2 || !confirmedDetails) {
      setErrorMsg('Enter your bank details and confirm that they are correct.');
      return;
    }

    if (!refIdRef.current) {
      if (!globalThis.crypto?.randomUUID) {
        setErrorMsg('A secure reference could not be created. Please use a current browser.');
        return;
      }
      refIdRef.current = crypto.randomUUID();
    }

    const requestId = refIdRef.current;
    setSellRef(requestId);
    setLookupInput(requestId);
    setStoredSellRef(requestId);
    setLoading(true);

    try {
      const data = await createSellRequest({
        requestId,
        username: cleaned,
        amountB: parsedAmount,
        bankName: bankName.trim(),
        accountNumber,
        accountName: accountName.trim(),
      });
      setLoading(false);
      setActiveSell(data);
      setAccountNumber('');
      setConfirmAccountNumber('');
      setAccountName('');
      setBankName('');
    } catch (err) {
      setLoading(false);
      if (err instanceof Error && err.message === 'BUYING_CLOSED') {
        reqSeqRef.current++;
        setSellConfig((prev) => (prev ? { ...prev, buying_open: false } : null));
        setAvailabilityError(false);
        setErrorMsg(
          'We are done buying today. No new request was created. If you already have a sell reference, check it below.'
        );
        return;
      }
      if (err instanceof Error && err.message.startsWith('MIN_AMOUNT_')) {
        const updatedMin = Number(err.message.replace('MIN_AMOUNT_', '')) || minAmountB;
        setSellConfig((prev) => (prev ? { ...prev, min_amount_b: updatedMin } : prev));
        setErrorMsg(`Minimum sell amount was updated to ${updatedMin.toLocaleString('en-NG')}B.`);
        return;
      }
      setErrorMsg(
        'We could not confirm that your request was saved. Check its status below using your reference before sending any funds, or retry using the same details.'
      );
    }
  }

  async function handleConfirmTransfer() {
    setLoading(true);
    setErrorMsg('');
    try {
      await markSellTransferSent(sellRef);
      setLoading(false);
      await lookupSellRequest(sellRef);
      setNoticeMsg('Your notice is saved. We still need to verify the game transfer manually.');
    } catch {
      setLoading(false);
      setErrorMsg(
        'Could not submit the transfer notice. Please retry or contact support with your sell reference.'
      );
    }
  }

  async function copyText(val: string, label: string) {
    try {
      await navigator.clipboard.writeText(val);
      setNoticeMsg(`${label} copied.`);
    } catch {
      setNoticeMsg(`Please copy the ${label.toLowerCase()} manually.`);
    }
  }

  function resetSellFlow() {
    setActiveSell(null);
    setSellRef('');
    setLookupInput('');
    setNoticeMsg('');
    setErrorMsg('');
    setUsername('');
    hasEditedAmountRef.current = false;
    setAmountInput(String(minAmountB));
    setConfirmedDetails(false);
    refIdRef.current = '';
    setStoredSellRef('');
  }

  const supportUrl = buildWhatsAppUrl(
    `Hello, I need help with my sell request. Reference: ${sellRef}`
  );

  return (
    <section className="sell-section" id="sell">
      <div className="wrap sell-layout">
        <div className="sell-intro">
          <span className="eyebrow">GOT GAME FUNDS TO SPARE?</span>
          <h2>
            Sell your funds.
            <br />
            <em>Get paid.</em>
          </h2>
          <p>
            Turn your extra Lagos Life funds into naira. We check your transfer and send your
            payout manually.
          </p>

          <div className="sell-rate">
            <span>OUR BUYING RATE</span>
            <strong>
              {formatNgn(ratePer1T)} <small>per 1T</small>
            </strong>
            <p>
              Minimum {minAmountB.toLocaleString('en-NG')}B · {minAmountB.toLocaleString('en-NG')}B
              gets {formatKobo(minPayoutKobo)}
            </p>
          </div>

          <p className="sell-safety">
            Never share your game password, bank PIN or one-time code. Save your private reference
            before sending funds.
          </p>
        </div>

        <div className="sell-card">
          <div className="sell-card-top">
            <div>
              <span className="card-kicker">THE SELL DESK</span>
              <h3>
                {activeSell
                  ? 'Your sell request'
                  : buyingOpen === false
                  ? 'Buying is closed'
                  : 'Make your move'}
              </h3>
            </div>
            <span className="currency">NGN ₦</span>
          </div>

          {buyingOpen === true && (
            <>
              <div className="buying-open-badge" role="status">
                <span /> We’re buying game funds
              </div>
              {statusNote && <p className="buying-status-note">{statusNote}</p>}
            </>
          )}

          {activeSell ? (
            <div className="sell-result">
              <div className="sell-status">
                <Check size={18} />
                <div>
                  <small>REQUEST STATUS</small>
                  <strong>{SELL_STATUS_LABELS[activeSell.status] || 'Contact support'}</strong>
                </div>
              </div>

              <div className="sell-reference">
                <small>YOUR PRIVATE SELL REFERENCE</small>
                <strong>{sellRef}</strong>
                <button
                  type="button"
                  className="copy"
                  onClick={() => copyText(sellRef, 'Reference')}
                >
                  <Copy size={14} /> Copy reference
                </button>
                <span>
                  Save this reference and share it only with support. You need it to check your
                  request.
                </span>
              </div>

              <div className="sell-total">
                <span>Amount to send</span>
                <strong>{Number(activeSell.amount_b).toLocaleString('en-NG')}B</strong>
                <small>Expected payout: {formatKobo(activeSell.payout_kobo)}</small>
              </div>

              {activeSell.status === 'awaiting_transfer' && (
                <>
                  <div className="sell-transfer">
                    <small>SEND IN LAGOS LIFE TO</small>
                    <strong>@{recipientHandle}</strong>
                    <button
                      type="button"
                      className="copy"
                      onClick={() => copyText(recipientHandle, 'Username')}
                    >
                      <Copy size={14} /> Copy username
                    </button>
                    <p>
                      Send {Number(activeSell.amount_b * 1e9).toLocaleString('en-NG')} in game funds
                      from the username you entered. Check the recipient carefully. Buying capacity
                      is not reserved for this request. Confirm with support before sending,
                      especially if buying has closed. We cannot detect the transfer automatically.
                    </p>
                    <button
                      type="button"
                      className="copy"
                      onClick={() => copyText(String(activeSell.amount_b * 1e9), 'Game amount')}
                    >
                      <Copy size={14} /> Copy game amount
                    </button>
                  </div>

                  <button
                    className="button order-button"
                    type="button"
                    disabled={loading}
                    onClick={handleConfirmTransfer}
                  >
                    {loading ? 'Saving...' : 'I have sent the game funds'} <ArrowRight size={18} />
                  </button>
                </>
              )}

              {activeSell.status !== 'awaiting_transfer' && (
                <p className="sell-small">
                  We check the transfer and send payouts manually. This status does not itself send
                  money.
                </p>
              )}

              {errorMsg && (
                <p className="error" role="alert">
                  {errorMsg}
                </p>
              )}
              {noticeMsg && (
                <p className="sell-notice" role="status">
                  {noticeMsg}
                </p>
              )}

              <div className="sell-result-actions">
                <button
                  type="button"
                  onClick={() => lookupSellRequest(sellRef)}
                  disabled={loading}
                >
                  Refresh status
                </button>
                <a href={supportUrl} target="_blank" rel="noopener noreferrer">
                  <MessageCircle size={15} /> Contact support
                </a>
              </div>

              <button type="button" className="sell-start-over" onClick={resetSellFlow}>
                Start another request
              </button>
            </div>
          ) : (
            <>
              {buyingOpen === false ? (
                <div className="buying-notice" role="status">
                  <strong>We’re done buying today.</strong>
                  <p>
                    {statusNote ||
                      'We are not accepting new sell requests right now. Please check back later.'}
                  </p>
                </div>
              ) : buyingOpen === null ? (
                <div className="buying-notice" role="status">
                  <strong>
                    {availabilityError ? 'Buying status unavailable' : 'Checking buying status...'}
                  </strong>
                  <p>
                    {availabilityError
                      ? 'Please try again shortly. Existing requests can still be checked below.'
                      : 'Please wait before starting a new sell request.'}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleCreateSell} className="sell-form">
                  <label>
                    Your Lagos Life username
                    <input
                      required
                      maxLength={40}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Your game username"
                      autoComplete="off"
                    />
                  </label>

                  <label>
                    Amount to sell, in billions (B)
                    <input
                      type="number"
                      min={minAmountB}
                      max="1000000"
                      step="1"
                      required
                      value={amountInput}
                      onChange={(e) => {
                        hasEditedAmountRef.current = true;
                        setAmountInput(e.target.value);
                      }}
                      inputMode="numeric"
                    />
                  </label>

                  <div className="sell-choices" aria-label="Quick amounts">
                    {quickAmounts.map((amt) => (
                      <button
                        type="button"
                        key={amt}
                        className={amountInput === String(amt) ? 'active' : ''}
                        aria-pressed={amountInput === String(amt)}
                        onClick={() => {
                          hasEditedAmountRef.current = true;
                          setAmountInput(String(amt));
                        }}
                      >
                        {amt >= 1000 ? `${amt / 1000}T` : `${amt}B`}
                      </button>
                    ))}
                  </div>

                  <div className="sell-total">
                    <span>Estimated payout</span>
                    <strong>{validAmount ? formatKobo(estimatedPayoutKobo) : 'Enter an amount'}</strong>
                    <small>At {formatNgn(ratePer1T)} per 1,000B. Amounts must be whole billions.</small>
                  </div>

                  <h4>Where should we pay you?</h4>
                  <p>
                    We use these details only to process your payout. Double check them before
                    submitting.
                  </p>

                  <div className="bank-picker" ref={bankPickerRef}>
                    <label htmlFor="sell-bank-input">Bank name</label>
                    <div className="bank-input-wrap">
                      <Search size={15} className="bank-search-icon" aria-hidden="true" />
                      <input
                        id="sell-bank-input"
                        required
                        maxLength={100}
                        value={bankName}
                        onFocus={() => setBankDropdownOpen(true)}
                        onChange={(e) => {
                          setBankName(e.target.value);
                          setBankDropdownOpen(true);
                        }}
                        placeholder="Search or select your bank (e.g. OPay, Kuda)"
                        autoComplete="off"
                        role="combobox"
                        aria-expanded={bankDropdownOpen}
                        aria-controls="bank-options-list"
                      />
                      <button
                        type="button"
                        className="bank-toggle"
                        aria-label={bankDropdownOpen ? 'Hide bank list' : 'Show bank list'}
                        onClick={() => setBankDropdownOpen((prev) => !prev)}
                      >
                        <ChevronDown size={16} />
                      </button>
                    </div>

                    {bankDropdownOpen && (
                      <div className="bank-dropdown" id="bank-options-list" role="listbox">
                        {filteredBanks.length ? (
                          filteredBanks.map((bank) => (
                            <button
                              type="button"
                              key={bank}
                              role="option"
                              aria-selected={bankName === bank}
                              className={`bank-option ${bankName === bank ? 'selected' : ''}`}
                              onClick={() => {
                                setBankName(bank);
                                setBankDropdownOpen(false);
                              }}
                            >
                              <span>{bank}</span>
                              {bankName === bank && <Check size={14} />}
                            </button>
                          ))
                        ) : (
                          <div className="bank-empty">
                            No matching bank in list. You can keep typing “{bankName.trim()}”.
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <label>
                    Account number
                    <input
                      required
                      inputMode="numeric"
                      maxLength={10}
                      pattern="[0-9]{10}"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder="10 digit account number"
                      autoComplete="off"
                    />
                  </label>

                  <label>
                    Confirm account number
                    <input
                      required
                      inputMode="numeric"
                      maxLength={10}
                      pattern="[0-9]{10}"
                      value={confirmAccountNumber}
                      onChange={(e) => setConfirmAccountNumber(e.target.value)}
                      placeholder="Enter it again"
                      autoComplete="off"
                    />
                  </label>

                  <label>
                    Account holder name
                    <input
                      required
                      maxLength={100}
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      placeholder="Name on your bank account"
                      autoComplete="off"
                    />
                  </label>

                  <label className="sell-confirm">
                    <input
                      type="checkbox"
                      required
                      checked={confirmedDetails}
                      onChange={(e) => setConfirmedDetails(e.target.checked)}
                    />
                    <span>
                      I have checked my bank details and understand that game transfers and payouts
                      are reviewed manually.
                    </span>
                  </label>

                  {errorMsg && (
                    <p className="error" role="alert">
                      {errorMsg}
                    </p>
                  )}

                  <button className="button order-button" disabled={loading}>
                    {loading ? 'Saving request...' : 'Start selling'} <ArrowRight size={18} />
                  </button>

                  <p className="sell-small">
                    Create your request first. Spots are not reserved against the buying target.
                    Confirm with support before sending, especially if buying has closed.
                  </p>
                </form>
              )}

              {buyingOpen !== true && errorMsg && (
                <p className="error" role="alert">
                  {errorMsg}
                </p>
              )}

              <form
                className="sell-lookup"
                onSubmit={(e) => {
                  e.preventDefault();
                  lookupSellRequest(lookupInput);
                }}
              >
                <label htmlFor="sell-ref-lookup">Check an existing sell request</label>
                <div>
                  <input
                    id="sell-ref-lookup"
                    value={lookupInput}
                    onChange={(e) => setLookupInput(e.target.value)}
                    placeholder="Paste your private reference"
                    autoComplete="off"
                  />
                  <button disabled={loading} type="submit">
                    Check
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
