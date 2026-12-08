import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, LifeBuoy, MessageCircle, Send } from 'lucide-react';
import {
  buildWhatsAppUrl,
  cleanUsername,
  TICKET_CATEGORIES,
  TICKET_STATUS_LABELS,
  USERNAME_REGEX,
  UUID_REGEX,
} from '../lib/constants';
import {
  createSupportTicket,
  lookupSupportTicket,
  sendPlayerTicketMessage,
  subscribeTicketMessages,
} from '../lib/firestoreApi';
import { SupportTicketRecord, TicketMessageRecord } from '../lib/types';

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

  const [ticketMessages, setTicketMessages] = useState<TicketMessageRecord[]>([]);
  const [playerReply, setPlayerReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [replyNotice, setReplyNotice] = useState('');

  useEffect(() => {
    const ticketId = lookupResult?.id;
    if (!ticketId) {
      setTicketMessages([]);
      return;
    }
    const unsub = subscribeTicketMessages(ticketId, (msgs) => {
      setTicketMessages(msgs);
    });
    return () => unsub();
  }, [lookupResult?.id]);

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
      const ticket = await createSupportTicket({
        username: cleanedUser,
        category,
        reference: reference.trim() || null,
        contact: contact.trim(),
        message: message.trim(),
      });
      setSubmitting(false);
      setCreatedTicket(ticket);
      setLookupInput(ticket.id);
      setLookupResult(ticket);
      setLookupError('');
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
    setReplyError('');
    setReplyNotice('');

    const trimmed = lookupInput.trim();
    if (!UUID_REGEX.test(trimmed)) {
      setLookupError('Enter the full ticket reference.');
      return;
    }

    setChecking(true);
    try {
      const data = await lookupSupportTicket(trimmed);
      setChecking(false);
      if (!data) {
        setLookupError('No support ticket found for that reference.');
        return;
      }
      setLookupResult(data);
    } catch {
      setChecking(false);
      setLookupError('Could not check this ticket. Please try again.');
    }
  }

  async function handleSendPlayerReply(e: React.FormEvent) {
    e.preventDefault();
    if (!lookupResult) return;
    const clean = playerReply.trim();
    if (clean.length < 2) {
      setReplyError('Enter a message before sending.');
      return;
    }

    setSendingReply(true);
    setReplyError('');
    setReplyNotice('');
    try {
      await sendPlayerTicketMessage(lookupResult.id, clean);
      setPlayerReply('');
      setReplyNotice('Message sent to support.');
      const refreshed = await lookupSupportTicket(lookupResult.id).catch(() => null);
      if (refreshed) setLookupResult(refreshed);
    } catch {
      setReplyError('Could not send your message. Please try again.');
    } finally {
      setSendingReply(false);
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
            send follow-up messages right here anytime, or message us directly on WhatsApp.
          </p>

          <div className="ticket-lookup">
            <form onSubmit={handleLookup}>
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
            </form>

            {lookupError && (
              <p className="error" role="alert">
                {lookupError}
              </p>
            )}

            {lookupResult && (
              <div className="tracking-result ticket-lookup-result" role="status">
                <small>TICKET STATUS · {lookupResult.category.toUpperCase()}</small>
                <strong>{TICKET_STATUS_LABELS[lookupResult.status] || lookupResult.status}</strong>

                <div className="ticket-thread">
                  <div className="ticket-msg ticket-msg-player">
                    <div className="ticket-msg-meta">
                      <span>You (@{lookupResult.username})</span>
                      <time>
                        {new Date(lookupResult.created_at).toLocaleString('en-NG', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                          timeZone: 'Africa/Lagos',
                        })}
                      </time>
                    </div>
                    <p>{lookupResult.message}</p>
                  </div>

                  {ticketMessages.length === 0 && lookupResult.admin_reply && (
                    <div className="ticket-msg ticket-msg-admin">
                      <div className="ticket-msg-meta">
                        <span>Admin Support</span>
                      </div>
                      <p>{lookupResult.admin_reply}</p>
                    </div>
                  )}

                  {ticketMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`ticket-msg ${
                        msg.sender === 'admin' ? 'ticket-msg-admin' : 'ticket-msg-player'
                      }`}
                    >
                      <div className="ticket-msg-meta">
                        <span>
                          {msg.sender === 'admin'
                            ? 'Admin Support'
                            : `You (@${lookupResult.username})`}
                        </span>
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

                {lookupResult.status !== 'closed' ? (
                  <form className="ticket-reply-form" onSubmit={handleSendPlayerReply}>
                    <textarea
                      className="ticket-textarea"
                      rows={2}
                      maxLength={1500}
                      value={playerReply}
                      onChange={(e) => setPlayerReply(e.target.value)}
                      placeholder="Write a follow-up message to support..."
                      required
                    />
                    {replyError && (
                      <p className="error" role="alert">
                        {replyError}
                      </p>
                    )}
                    {replyNotice && <p className="ticket-reply-notice">{replyNotice}</p>}
                    <button
                      className="button primary ticket-send-btn"
                      type="submit"
                      disabled={sendingReply}
                    >
                      <Send size={14} /> {sendingReply ? 'Sending...' : 'Send message'}
                    </button>
                  </form>
                ) : (
                  <small className="ticket-closed-note">
                    This ticket is closed. Open a new ticket or message us on WhatsApp if you need
                    more help.
                  </small>
                )}
              </div>
            )}
          </div>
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
