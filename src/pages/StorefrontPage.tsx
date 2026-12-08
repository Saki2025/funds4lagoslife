import React from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  ChevronDown,
  Lock,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { DailyDropSection } from '../components/DailyDropSection';
import { SellDeskSection } from '../components/SellDeskSection';
import { ShopSection } from '../components/ShopSection';
import { SiteNotifications } from '../components/SiteNotifications';
import { SupportTicketSection } from '../components/SupportTicketSection';
import { TrackOrderSection } from '../components/TrackOrderSection';
import { buildWhatsAppUrl } from '../lib/constants';

interface StorefrontPageProps {
  onNavigate: (path: string) => void;
}

export function StorefrontPage({ onNavigate }: StorefrontPageProps) {
  function navigateTo(e: React.MouseEvent<HTMLAnchorElement>, path: string) {
    e.preventDefault();
    onNavigate(path);
  }

  return (
    <div id="top">
      <div className="announcement">
        <span>MADE FOR LAGOS LIFE PLAYERS</span>
        <span className="announcement-right">
          A little more life in your game <span>✳</span>
        </span>
      </div>

      <header className="header">
        <BrandMark />
        <nav>
          <a href="#how">How it works</a>
          <a href="#rates">Our rates</a>
          <a href="#track">Track order</a>
          <a href="#support">Support</a>
          <a href="#faq">FAQs</a>
        </nav>
        <a href="#rates" className="nav-cta">
          Get game funds <ArrowUpRight size={16} />
        </a>
      </header>

      <main>
        <SiteNotifications />
        <section className="hero wrap">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="dot" /> YOUR LAGOS LIFE TOP UP SPOT
            </div>
            <h1>
              Your Lagos Life,
              <br />
              <em>with more funds.</em>
            </h1>
            <p>
              Need some extra game money? Pick a pack, make a transfer, and get back to living your
              Lagos Life.
            </p>
            <div className="hero-actions">
              <a className="button primary" href="#rates">
                Shop game funds <ArrowRight size={18} />
              </a>
              <a className="text-link" href="#how">
                See how it works <ArrowDown size={15} />
              </a>
            </div>
            <div className="hero-note">
              <span className="mini-icon">
                <Wallet size={17} />
              </span>
              <span>
                Made for <b>Lagos Life players.</b>
              </span>
            </div>
          </div>

          <div className="hero-art" aria-label="Lagos Life game funds">
            <div className="hero-art-top">
              <span>YOUR GAME WALLET</span>
              <span>✦ ✦ ✦</span>
            </div>
            <div className="game-wallet">
              <div className="wallet-top">
                <span>✳</span>
                <span>LAGOS LIFE FUNDS</span>
              </div>
              <div className="wallet-cash">
                ₦ <strong>120B</strong>
              </div>
              <div className="wallet-bottom">
                <span>READY FOR YOUR NEXT MOVE</span>
                <Wallet size={24} />
              </div>
            </div>
            <div className="floating-tag tag-one">💸 &nbsp; Big moves!</div>
            <div className="floating-tag tag-two">✨ &nbsp; Let's play</div>
            <div className="hero-art-bottom">
              A LITTLE TOP UP, A LOT OF POSSIBILITIES <span>↗</span>
            </div>
          </div>
        </section>

        <section className="trust-strip wrap" aria-label="Verified buyer and seller protection">
          <div className="trust-item">
            <span className="trust-icon">
              <Zap size={18} />
            </span>
            <div>
              <strong>30s – 2 min delivery</strong>
              <small>Fast crediting once payment is confirmed</small>
            </div>
          </div>
          <div className="trust-item">
            <span className="trust-icon">
              <Lock size={18} />
            </span>
            <div>
              <strong>Zero passwords ever</strong>
              <small>Username-only transfers &amp; payouts</small>
            </div>
          </div>
          <div className="trust-item">
            <span className="trust-icon">
              <ShieldCheck size={18} />
            </span>
            <div>
              <strong>Quote-locked rates</strong>
              <small>Exact naira price locked before bank transfer</small>
            </div>
          </div>
          <div className="trust-item">
            <span className="trust-icon">
              <BadgeCheck size={18} />
            </span>
            <div>
              <strong>Live tracking &amp; support</strong>
              <small>Private order IDs, tickets &amp; WhatsApp desk</small>
            </div>
          </div>
        </section>

        <section className="how-section wrap" id="how">
          <div className="section-heading">
            <div>
              <div className="eyebrow muted">EASY AS 1, 2, 3</div>
              <h2>
                Here’s how <em>it works.</em>
              </h2>
            </div>
            <p>No endless DMs. Just a few simple steps.</p>
          </div>

          <div className="steps">
            <div className="step">
              <div className="step-top">
                <span className="step-icon peach">
                  <Wallet size={23} />
                </span>
                <span>01 / 03</span>
              </div>
              <h3>Pick your pack</h3>
              <p>Choose the amount you want and enter your Lagos Life username.</p>
            </div>

            <div className="step">
              <div className="step-top">
                <span className="step-icon lime">
                  <Banknote size={23} />
                </span>
                <span>02 / 03</span>
              </div>
              <h3>Make a transfer</h3>
              <p>Pay the exact amount to the MONIE POINT account shown at checkout.</p>
            </div>

            <div className="step">
              <div className="step-top">
                <span className="step-icon lavender">
                  <Sparkles size={23} />
                </span>
                <span>03 / 03</span>
              </div>
              <h3>Get back to living</h3>
              <p>Once we confirm your payment, we'll send your funds in the game.</p>
            </div>
          </div>
        </section>

        <ShopSection onNavigate={onNavigate} />

        <DailyDropSection />

        <SellDeskSection />

        <TrackOrderSection />

        <SupportTicketSection />

        <section className="faq-section wrap" id="faq">
          <div className="faq-intro">
            <div className="eyebrow muted">NEED A HAND?</div>
            <h2>
              Got <em>questions?</em>
            </h2>
            <p>Everything you need before you make your move.</p>
          </div>

          <div className="faq-list">
            <details>
              <summary>
                Is Funds4LagosLife safe and legitimate? <ChevronDown size={18} />
              </summary>
              <p>
                Yes. Every checkout quote locks your exact naira price before you pay, transfers go
                only to our verified MONIE POINT account, we never ask for your game password or bank
                PIN, and every order, sell request, and support ticket receives a private reference
                ID you can track live.
              </p>
            </details>

            <details>
              <summary>
                What am I buying? <ChevronDown size={18} />
              </summary>
              <p>
                These are virtual funds for use inside Lagos Life, not real-world money.
              </p>
            </details>

            <details>
              <summary>
                How will I get my funds? <ChevronDown size={18} />
              </summary>
              <p>
                After you submit your transfer details, we manually check the payment and send your
                selected funds to your Lagos Life username. Crediting usually takes 30 seconds to 2
                minutes after payment confirmation. Make sure your game settings allow incoming
                transfers.
              </p>
            </details>

            <details>
              <summary>
                How fast do sell-fund payouts arrive? <ChevronDown size={18} />
              </summary>
              <p>
                Once you send your game funds to the active Sell Desk account and submit your
                transfer notice, we verify the transfer manually and send naira directly to your
                selected Nigerian bank account.
              </p>
            </details>

            <details>
              <summary>
                Is payment confirmed automatically? <ChevronDown size={18} />
              </summary>
              <p>
                Not yet. We review each transfer manually before sending game funds. Submitting an
                order does not confirm payment.
              </p>
            </details>

            <details>
              <summary>
                How do I get help or request a refund? <ChevronDown size={18} />
              </summary>
              <p>
                Contact us on WhatsApp or open a support ticket with your order reference and payment
                details. If your game funds were delivered, return them so we can confirm receipt
                and refund you. Refunds usually take 10 to 30 minutes after confirmation.{' '}
                <a
                  className="support-link"
                  href="/refund-policy"
                  onClick={(e) => navigateTo(e, '/refund-policy')}
                >
                  Read our refund policy ↗
                </a>
              </p>
            </details>

            <details>
              <summary>
                Do you need my game password? <ChevronDown size={18} />
              </summary>
              <p>
                No. We only need your Lagos Life username. Never share your password with anyone.
              </p>
            </details>
          </div>
        </section>

        <section className="closing wrap">
          <span>✳</span>
          <div>
            <small>READY TO GET BACK TO THE GAME?</small>
            <h2>Your next move starts here.</h2>
          </div>
          <a href="#rates" className="button closing-button">
            Find your pack <ArrowUpRight size={18} />
          </a>
        </section>
      </main>

      <footer className="footer wrap">
        <BrandMark />
        <p>For the life you're building, in the game.</p>
        <div>
          <span>© {new Date().getFullYear()} Funds4LagosLife</span>
          <span>Independent of Lagos Life · Zero-password policy.</span>
          <a href={buildWhatsAppUrl()} target="_blank" rel="noopener noreferrer">
            WhatsApp support ↗
          </a>
          <a href="/refund-policy" onClick={(e) => navigateTo(e, '/refund-policy')}>
            Refund policy
          </a>
          <a href="/admin" aria-label="Admin" onClick={(e) => navigateTo(e, '/admin')}>
            .
          </a>
        </div>
      </footer>
    </div>
  );
}
