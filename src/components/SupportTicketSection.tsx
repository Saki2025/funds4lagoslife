import React, { useState } from 'react';
import { ArrowRight, Check, Copy, LifeBuoy, MessageCircle } from 'lucide-react';
import {
  buildWhatsAppUrl,
  cleanUsername,
  TICKET_CATEGORIES,
  TICKET_STATUS_LABELS,
  USERNAME_REGEX,
  UUID_REGEX,
} from '../lib/constants';
import { SupportTicketRecord } from '../lib/types';

export function SupportTicketSection() {
  const [username, setUsername] = useState('');
  const [category, setCategory] = useState(TICKET_CATEGORIES[0]);
  const [reference, setReference] = useState('');
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');

  const [createdTicket, setCreatedTicket] = useState<SupportTicketRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  const [lookupInput, setLookupInput] = useState('');
  const [lookupResult, setLookupResult] = useState<SupportTicketRecord | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [checking, setChecking] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const cleanedUser = cleanUsername(username);
    if (!USERNAME_REGEX.test(cleanedUser)) {
      setErrorMsg('Enter a valid Lagos Life username.');
      return;
    }
    if (contact.trim().length < 3) {
      setErrorMsg('Enter a WhatsApp number or email so we can reach you.');
      return;
    }
    if (message.trim().length < 5) {
      setErrorMsg('Please describe your issue in a few words.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanedUser,
          category,
          reference: reference.trim() || null,
          contact: contact.trim(),
          message: message.trim(),
        }),
      });
      setSubmitting(false);
      if (!res.ok) {
        setErrorMsg('Could not submit your support ticket. Please check your details and try again.');
        return;
      }
      const ticket = (await res.json()) as SupportTicketRecord;
      setCreatedTicket(ticket);
      setLookupInput(ticket.id);
      setUsername('');
      setReference('');
      setContact('');
      setMessage('');
    } catch {
      setSubmitting(false);
      setErrorMsg('Could not submit your support ticket. Please try again.');
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLookupResult(null);
    setLookupError('');

    const trimmed = lookupInput.trim();
    if (!UUID_REGEX.test(trimmed)) {
      setLookupError('Enter the full ticket reference.');
      return;
    }

    setChecking(true);
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(trimmed)}`);
      setChecking(false);
      if (res.status === 404) {
        setLookupError('No support ticket found for that reference.');
        return;
      }
      if (!res.ok) {
        setLookupError('Could not check this ticket. Please try again.');
        return;
      }
      const data = (await res.json()) as SupportTicketRecord;
      setLookupResult(data);
    } catch {
      setChecking(false);
      setLookupError('Could not check this ticket. Please try again.');
    }
  }

  async function copyTicketId() {
    if (!createdTicket) return;
    try {
      await navigator.clipboard.writeText(createdTicket.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <section className="support-section wrap" id="support">
      <div className="support-card">
        <div className="support-intro">
          <span className="eyebrow">
            <LifeBuoy size={15} /> SUPPORT TICKET
          </span>
          <h2>
            Need help with an <em>order or payout?</em>
          </h2>
          <p>
            Open a support ticket below and save your ticket reference. You can check replies and
            updates right here anytime, or message us directly on WhatsApp.
          </p>

          <form className="ticket-lookup" onSubmit={handleLookup}>
            <label htmlFor="ticket-lookup-input">Check an existing ticket</label>
            <div className="tracking-row">
              <input
                id="ticket-lookup-input"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Paste your ticket reference"
                autoComplete="off"
                required
              />
              <button className="button primary" disabled={checking} type="submit">
                {checking ? 'Checking...' : 'Check'} <ArrowRight size={16} />
              </button>
            </div>

            {lookupError && (
              <p className="error" role="alert">
                {lookupError}
              </p>
            )}

            {lookupResult && (
              <div className="tracking-result" role="status">
                <small>TICKET STATUS · {lookupResult.category.toUpperCase()}</small>
                <strong>{TICKET_STATUS_LABELS[lookupResult.status] || lookupResult.status}</strong>
                <span>
                  @{lookupResult.username} · {lookupResult.message}
                </span>
                {lookupResult.admin_reply && (
                  <div className="ticket-reply">
                    <small>SUPPORT REPLY</small>
                    <p>{lookupResult.admin_reply}</p>
                  </div>
                )}
              </div>
            )}
          </form>
        </div>

        <div className="support-form-panel">
          {createdTicket ? (
            <div className="ticket-created">
              <span className="success-icon">
                <Check size={24} />
              </span>
              <h3>Ticket submitted.</h3>
              <p>
                We’ve logged your request for @{createdTicket.username}. Save your ticket reference
                below to check our reply.
              </p>

              <div className="quote-reference">
                <small>YOUR TICKET REFERENCE</small>
                <strong>{createdTicket.id}</strong>
                <button type="button" className="copy quote-copy" onClick={copyTicketId}>
                  <Copy size={14} /> {copiedId ? 'Copied' : 'Copy reference'}
                </button>
              </div>

              <div className="sell-result-actions">
                <a
                  href={buildWhatsAppUrl(
                    `Hello, I opened support ticket ${createdTicket.id} (@${createdTicket.username}, ${createdTicket.category}): ${createdTicket.message}`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={15} /> Send on WhatsApp
                </a>
                <button type="button" onClick={() => setCreatedTicket(null)}>
                  Open another ticket
                </button>
              </div>
            </div>
          ) : (
            <form className="ticket-form" onSubmit={handleSubmit}>
              <div className="ticket-grid">
                <label>
                  Lagos Life username
                  <input
                    required
                    maxLength={40}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="yourusername"
                    autoComplete="off"
                  />
                </label>

                <label>
                  Issue category
                  <select
                    className="ticket-select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {TICKET_CATEGORIES.map((cat) => (
                      <option value={cat} key={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="ticket-grid">
                <label>
                  WhatsApp or email
                  <input
                    required
                    maxLength={120}
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="Phone or email for follow-up"
                    autoComplete="off"
                  />
                </label>

                <label>
                  Order / sell reference <span>Optional</span>
                  <input
                    maxLength={100}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="Paste reference if applicable"
                    autoComplete="off"
                  />
                </label>
              </div>

              <label>
                How can we help?
                <textarea
                  className="ticket-textarea"
                  required
                  maxLength={1500}
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe the issue with your transfer, delivery, or payout..."
                />
              </label>

              {errorMsg && (
                <p className="error" role="alert">
                  {errorMsg}
                </p>
              )}

              <button className="button order-button" type="submit" disabled={submitting}>
                {submitting ? 'Submitting ticket...' : 'Submit support ticket'}{' '}
                <ArrowRight size={18} />
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
