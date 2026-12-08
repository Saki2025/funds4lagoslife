import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, X } from 'lucide-react';
import { subscribePublicAnnouncements } from '../lib/firestoreApi';
import { playNotificationRing, unlockNotificationAudio } from '../lib/sound';
import { AnnouncementCategory, AnnouncementRecord } from '../lib/types';

const PREF_STORAGE_KEY = 'f4l_notif_pref';
const SEEN_STORAGE_KEY = 'f4l_notif_seen_ids';
const SEEN_TIME_KEY = 'f4l_notif_seen_at';
const DEFAULT_TITLE = 'Funds4LagosLife – Buy & Sell Lagos Life Game Funds';

type NotifPreference = 'accepted' | 'dismissed' | null;

const CATEGORY_LABELS: Record<AnnouncementCategory, string> = {
  update: 'Shop update',
  promo: 'Daily Drop',
  rates: 'Rates update',
  alert: 'Important alert',
};

function readStoredPref(): NotifPreference {
  try {
    const val = localStorage.getItem(PREF_STORAGE_KEY);
    if (val === 'accepted' || val === 'dismissed') return val;
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeStoredPref(pref: 'accepted' | 'dismissed') {
  try {
    localStorage.setItem(PREF_STORAGE_KEY, pref);
  } catch {
    // ignore
  }
}

function readSeenIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.map(String));
      }
    }
  } catch {
    // ignore
  }
  return new Set();
}

function writeSeenIds(ids: Set<string>) {
  try {
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify([...ids].slice(-100)));
    localStorage.setItem(SEEN_TIME_KEY, new Date().toISOString());
  } catch {
    // ignore
  }
}

function readSeenTimeMs(): number {
  try {
    const raw = localStorage.getItem(SEEN_TIME_KEY);
    if (raw) {
      const ms = Date.parse(raw);
      if (Number.isFinite(ms)) return ms;
    }
  } catch {
    // ignore
  }
  return 0;
}

function getBrowserPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

async function getSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;
    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 800)),
    ]);
    return ready;
  } catch {
    return null;
  }
}

async function dispatchBrowserNotification(title: string, body: string, tag: string) {
  if (getBrowserPermission() !== 'granted') return;

  const options = {
    body,
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    tag,
    renotify: true,
    silent: false,
    vibrate: [180, 90, 180],
    data: { url: window.location.href },
  };

  try {
    const swReg = await getSwRegistration();
    if (swReg && typeof swReg.showNotification === 'function') {
      await swReg.showNotification(title, options);
      return;
    }
  } catch {
    // Fall back to Notification constructor below
  }

  try {
    const notification = new Notification(title, {
      body,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag,
      silent: false,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Fallback handled by live in-page toast + Web Audio chime
  }
}

export function SiteNotifications() {
  const [pref, setPref] = useState<NotifPreference>(readStoredPref);
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(
    getBrowserPermission
  );
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [toastQueue, setToastQueue] = useState<AnnouncementRecord[]>([]);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const seenIdsRef = useRef<Set<string>>(readSeenIds());
  const firstLoadRef = useRef(true);
  const originalTitleRef = useRef(
    typeof document !== 'undefined' && document.title ? document.title : DEFAULT_TITLE
  );
  const titleBlinkTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Ignore if preview frame restricts service workers
      });
    }
  }, []);

  useEffect(() => {
    if (pref !== 'accepted') return;

    function handleUserGesture() {
      void unlockNotificationAudio();
    }

    window.addEventListener('pointerdown', handleUserGesture, { passive: true });
    window.addEventListener('keydown', handleUserGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUserGesture);
      window.removeEventListener('keydown', handleUserGesture);
    };
  }, [pref]);

  useEffect(() => {
    function clearTabAlert() {
      if (titleBlinkTimerRef.current !== null) {
        window.clearInterval(titleBlinkTimerRef.current);
        titleBlinkTimerRef.current = null;
      }
      if (typeof document !== 'undefined') {
        document.title = originalTitleRef.current;
      }
    }

    function handleFocusOrVisible() {
      if (!document.hidden) {
        clearTabAlert();
      }
    }

    window.addEventListener('focus', clearTabAlert);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    return () => {
      clearTabAlert();
      window.removeEventListener('focus', clearTabAlert);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, []);

  function alertBackgroundTab(count: number, latestTitle: string) {
    if (typeof document === 'undefined' || !document.hidden) return;
    if (titleBlinkTimerRef.current !== null) {
      window.clearInterval(titleBlinkTimerRef.current);
    }
    const alertLabel = `(${count}) ${latestTitle} · Funds4LagosLife`;
    let showAlert = true;
    document.title = alertLabel;
    titleBlinkTimerRef.current = window.setInterval(() => {
      if (!document.hidden) {
        if (titleBlinkTimerRef.current !== null) {
          window.clearInterval(titleBlinkTimerRef.current);
          titleBlinkTimerRef.current = null;
        }
        document.title = originalTitleRef.current;
        return;
      }
      showAlert = !showAlert;
      document.title = showAlert ? alertLabel : originalTitleRef.current;
    }, 1200);
  }

  useEffect(() => {
    const unsub = subscribePublicAnnouncements(
      (items) => {
        setAnnouncements(items);

        const seenIds = seenIdsRef.current;
        const lastSeenMs = readSeenTimeMs();

        if (pref === 'accepted') {
          const freshItems = items.filter((item) => {
            if (seenIds.has(item.id)) return false;
            const createdMs = Date.parse(item.created_at);
            if (firstLoadRef.current && lastSeenMs > 0) {
              return Number.isFinite(createdMs) && createdMs > lastSeenMs;
            }
            return !firstLoadRef.current || lastSeenMs === 0;
          });

          if (freshItems.length > 0) {
            const toAlert = firstLoadRef.current ? freshItems.slice(0, 2) : freshItems;
            setToastQueue((prev) => {
              const existing = new Set(prev.map((t) => t.id));
              const appended = toAlert.filter((i) => !existing.has(i.id));
              return [...appended, ...prev].slice(0, 3);
            });

            void playNotificationRing();

            if (!firstLoadRef.current) {
              for (const item of toAlert) {
                void dispatchBrowserNotification(item.title, item.body, item.id);
              }
            } else {
              void dispatchBrowserNotification(toAlert[0].title, toAlert[0].body, toAlert[0].id);
            }

            alertBackgroundTab(freshItems.length, toAlert[0].title);

            for (const item of freshItems) {
              seenIds.add(item.id);
            }
            writeSeenIds(seenIds);
          }

          if (firstLoadRef.current && lastSeenMs === 0) {
            for (const item of items) {
              seenIds.add(item.id);
            }
            writeSeenIds(seenIds);
          }

          const unread = items.filter((item) => !seenIds.has(item.id)).length;
          setUnreadCount(unread);
        } else {
          const unread = items.filter((item) => !seenIds.has(item.id)).length;
          setUnreadCount(unread);
        }

        firstLoadRef.current = false;
      },
      () => {
        // Ignore transient offline errors on passive listener
      }
    );

    return () => unsub();
  }, [pref]);

  async function handleAcceptNotifications() {
    writeStoredPref('accepted');
    setPref('accepted');
    await unlockNotificationAudio();

    void playNotificationRing();

    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        try {
          const res = await Notification.requestPermission();
          setBrowserPerm(res);
          if (res === 'granted') {
            void dispatchBrowserNotification(
              'Funds4LagosLife notifications active',
              'You will hear a ring and get alerts for Daily Drops, rates, and shop updates.',
              'f4l-welcome'
            );
          }
        } catch {
          // ignore
        }
      } else {
        setBrowserPerm(Notification.permission);
        if (Notification.permission === 'granted') {
          void dispatchBrowserNotification(
            'Funds4LagosLife notifications active',
            'You will hear a ring and get alerts for Daily Drops, rates, and shop updates.',
            'f4l-welcome'
          );
        }
      }
    }

    if (announcements.length > 0) {
      setToastQueue([announcements[0]]);
      const seenIds = seenIdsRef.current;
      for (const item of announcements) {
        seenIds.add(item.id);
      }
      writeSeenIds(seenIds);
      setUnreadCount(0);
    }
  }

  function handleDismissPrompt() {
    writeStoredPref('dismissed');
    setPref('dismissed');
  }

  function toggleInbox() {
    const nextOpen = !inboxOpen;
    setInboxOpen(nextOpen);
    if (nextOpen) {
      void unlockNotificationAudio();
      const seenIds = seenIdsRef.current;
      for (const item of announcements) {
        seenIds.add(item.id);
      }
      writeSeenIds(seenIds);
      setUnreadCount(0);
    }
  }

  function dismissToast(id: string) {
    setToastQueue((prev) => prev.filter((item) => item.id !== id));
  }

  return (
    <>
      {pref === null && (
        <section className="notif-optin-wrap wrap" aria-label="Website notifications permission">
          <div className="notif-optin-bar">
            <div className="notif-optin-copy">
              <span className="notif-optin-icon" aria-hidden="true">
                <BellRing size={18} />
              </span>
              <div>
                <strong>Get instant updates from Funds4LagosLife</strong>
                <p>
                  Accept notifications to receive Chrome alerts and a live ring sound for Daily
                  Drops, rate updates, and admin messages.
                </p>
              </div>
            </div>
            <div className="notif-optin-actions">
              <button
                type="button"
                className="button primary notif-accept-btn"
                onClick={handleAcceptNotifications}
              >
                <Bell size={15} /> Allow notifications
              </button>
              <button
                type="button"
                className="notif-later-btn"
                onClick={handleDismissPrompt}
              >
                Not now
              </button>
            </div>
          </div>
        </section>
      )}

      {toastQueue.length > 0 && (
        <div className="notif-toast-stack" role="region" aria-label="Live shop notifications">
          {toastQueue.map((item) => (
            <article className="notif-toast" key={item.id}>
              <div className="notif-toast-head">
                <span className="notif-toast-meta">
                  {CATEGORY_LABELS[item.category]} ·{' '}
                  {new Date(item.created_at).toLocaleTimeString('en-NG', {
                    hour: 'numeric',
                    minute: '2-digit',
                    timeZone: 'Africa/Lagos',
                  })}{' '}
                  WAT
                </span>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => dismissToast(item.id)}
                >
                  <X size={15} />
                </button>
              </div>
              <strong>{item.title}</strong>
              <p>{item.body}</p>
            </article>
          ))}
        </div>
      )}

      <div className="notif-launcher-wrap">
        {inboxOpen && (
          <aside className="notif-inbox" aria-label="Admin updates inbox">
            <div className="notif-inbox-head">
              <div>
                <strong>Shop notifications</strong>
                <span>
                  {pref === 'accepted'
                    ? browserPerm === 'granted'
                      ? 'Chrome & site alerts on'
                      : 'Live site alerts on'
                    : 'Notifications paused'}
                </span>
              </div>
              <button type="button" aria-label="Close notifications" onClick={() => setInboxOpen(false)}>
                <X size={16} />
              </button>
            </div>

            {pref !== 'accepted' && (
              <div className="notif-inbox-enable">
                <p>Turn on notifications to hear a ring and receive admin updates automatically.</p>
                <button
                  type="button"
                  className="button primary notif-accept-btn"
                  onClick={handleAcceptNotifications}
                >
                  <Bell size={14} /> Enable notifications
                </button>
              </div>
            )}

            <div className="notif-inbox-list">
              {announcements.length ? (
                announcements.map((item) => (
                  <div className="notif-inbox-item" key={item.id}>
                    <div className="notif-inbox-meta">
                      {CATEGORY_LABELS[item.category]} ·{' '}
                      {new Date(item.created_at).toLocaleString('en-NG', {
                        timeZone: 'Africa/Lagos',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}{' '}
                      WAT
                    </div>
                    <strong>{item.title}</strong>
                    <p>{item.body}</p>
                  </div>
                ))
              ) : (
                <p className="notif-inbox-empty">No updates sent yet. Check back soon.</p>
              )}
            </div>

            {pref === 'accepted' && (
              <div className="notif-inbox-foot">
                <button
                  type="button"
                  className="notif-mute-btn"
                  onClick={() => {
                    writeStoredPref('dismissed');
                    setPref('dismissed');
                  }}
                >
                  <BellOff size={13} /> Pause notifications
                </button>
              </div>
            )}
          </aside>
        )}

        <button
          type="button"
          className={`notif-launcher ${unreadCount > 0 ? 'has-unread' : ''}`}
          onClick={toggleInbox}
          aria-expanded={inboxOpen}
          aria-label="View shop updates and notifications"
        >
          <Bell size={16} />
          <span>Updates</span>
          {unreadCount > 0 && <span className="notif-count">{unreadCount}</span>}
        </button>
      </div>
    </>
  );
}
