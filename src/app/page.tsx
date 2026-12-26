import Link from "next/link";
import { ArchitectureLayers } from "@/components/ArchitectureLayers";
import { LandingDemo } from "@/components/LandingDemo";
import { LivePublicQesFeed } from "@/components/LivePublicQesFeed";
import { PricingCards } from "@/components/PricingCards";
import { PublicQesScanner } from "@/components/PublicQesScanner";
import { TrustBadgeCard } from "@/components/TrustBadgeCard";
import { QesFront } from "@/components/QesFront";
import { Quickstart } from "@/components/Quickstart";
import { ReleaseFeed } from "@/components/ReleaseFeed";
import { RevealRoot } from "@/components/RevealRoot";
import { SentinelEye } from "@/components/SentinelEye";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { SurveillanceRoadmap } from "@/components/SurveillanceRoadmap";
import { TelemetryScope } from "@/components/TelemetryScope";
import { GITHUB_REPO_URL, X_ACCOUNT_URL } from "@/lib/links";

export default function HomePage() {
  return (
    <RevealRoot>
      <SiteHeader />
      <div className="wrap landing">
        <PublicQesScanner />
        <LivePublicQesFeed />
      </div>
      <ReleaseFeed />
      <main className="wrap landing">
        <ArchitectureLayers />
        <TrustBadgeCard />
        <section className="hero hero-hud">
          <div className="hero-grid" aria-hidden="true" />
          <div className="hero-scan" aria-hidden="true" />
          <div className="hero-laser" aria-hidden="true" />
          <div className="hero-hud-frame" aria-hidden="true" />
          <div className="hero-layout">
            <div className="hero-copy">
              <div className="kicker">Independent watchdog for AI agents and trading bots</div>
              <p className="wordmark">Killswitch</p>
              <h1>Verify your bots. Don&apos;t trust them.</h1>
              <div className="qes-hero">
                <div className="qes-hero-title">
                  <span className="qes-hero-tag">QES</span>
                  <strong>QUANTUM EXPOSURE SURVEILLANCE</strong>
                </div>
                <p>
                  Scans watched wallets on 10 live chains for exposed on-chain public keys, alerts when hot bot wallets
                  exceed your cap, and dual-signs kill-switch webhooks.
                </p>
                <p className="qes-privacy">Zero private keys · Read-only privacy</p>
              </div>
              <p className="lead">
                Killswitch catches silent, broken, or lying bots. It enforces hard safety rules, watches public
                Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin wallets read-only, and fires instant alerts plus HMAC-SHA256 signed kill-switch
                webhooks.
              </p>
            </div>
            <SentinelEye />
          </div>
          <div className="hero-actions">
            <Link href="/signup" className="btn btn-primary">
              30-Day Free Trial · 1 bot + 1 wallet
            </Link>
            <Link href="/login" className="btn">
              Log in
            </Link>
            <Link href="/docs" className="btn btn-ghost">
              Read the docs
            </Link>
            <a href={GITHUB_REPO_URL} className="btn" target="_blank" rel="noopener noreferrer">
              Open Source on GitHub
            </a>
            <a href={X_ACCOUNT_URL} className="btn" target="_blank" rel="noopener noreferrer">
              @killswitch5bot on X
            </a>
          </div>
        </section>

        <section className="section card">
          <div className="kicker">v2.2 · Live</div>
          <h2>Free public token risk scanner and live interactive attack simulator</h2>
          <p className="muted">
            Scan a Solana mint or EVM contract on <Link href="/scan">/scan</Link> with live DexScreener, RugCheck, and
            GoPlus data. Run the three sandbox drills on <Link href="/simulate">/simulate</Link> against the real
            Killswitch defense engine.
          </p>
        </section>

        <section className="section card">
          <div className="kicker">v2.1 · Live</div>
          <h2>Official /token anti-scam hub, public /status wall, and a 3-line bot SDK</h2>
          <p className="muted">
            Verify $KSW launch status on <Link href="/token">/token</Link> before trusting any contract address.
            Watch live server telemetry on <Link href="/status">/status</Link>. Drop the Node/TypeScript or Python SDK
            into a bot from <Link href="/sdk">/sdk</Link>.
          </p>
        </section>

        <section className="section card">
          <div className="kicker">v2.0 · Live</div>
          <h2>Instant Telegram and Discord alerts, plus custom auto-trip rules</h2>
          <p className="muted">
            Each bot can send masked Discord and Telegram alerts for stale heartbeats, drain-velocity spikes,
            Threat-Graph CRITICAL correlations, and kill-switch trips. Operators can set a per-bot heartbeat timeout,
            drain threshold, and which of those events automatically pause the bot and fire the signed kill-switch webhook.
            Saved webhook URLs and Telegram bot tokens are never returned in full.
          </p>
        </section>

        <section className="section card">
          <div className="kicker">Cybersecurity Suite · Live</div>
          <h2>Secret-leak guard, audit log, and drain radar</h2>
          <p className="muted">
            Killswitch blocks leaked API keys, private keys, and seed phrases before they are stored. Security events are
            written to a SHA-256 hash-chained audit log. Watched wallets show QES grade, outflow-velocity status, and a
            zero-key read-only badge. Webhook URLs are checked against private and metadata addresses, and login, signup,
            heartbeat, and billing routes are rate-limited.
          </p>
        </section>

        <QesFront />

        <SurveillanceRoadmap />

        <TelemetryScope label="Active bot monitoring" />

        <section className="section">
          <h2>Live demo preview</h2>
          <p className="muted">Seeded sample bots in Green, Warning, Down, and Kill-Switch Armed states. Click a card to inspect it.</p>
          <div style={{ marginTop: 16 }}>
            <LandingDemo />
          </div>
        </section>

        <section className="section">
          <h2>Pricing</h2>
          <p className="muted">
            The 30-Day Free Trial is $0 for 30 days and includes 1 bot + 1 wallet. After day 30, upgrade to Pro ($9.99/mo) or Max ($19.99/mo) with Solana USDC or SOL, or with transparent Zcash
            (ZEC), to keep monitoring active. The paying wallet signs a one-time confirmation before a plan turns on.{" "}
            <Link href="/requirements">Requirements & Restrictions</Link>
          </p>
          <p className="muted">
            Killswitch accepts Zcash (ZEC) and Solana, monitors OpenAI-powered and autonomous AI agents, and is
            onboarding early builders and partners as we grow.
          </p>
          <div style={{ marginTop: 16 }}>
            <PricingCards reveal />
          </div>
        </section>

        <section className="section grid-3">
          <article className="card reveal-card" data-reveal style={{ ["--reveal-delay" as string]: "0ms" }}>
            <h3>Quantum Exposure Surveillance</h3>
            <p className="muted">QES scans watched wallets for exposed on-chain public keys, alerts when a hot bot wallet exceeds your balance cap, and dual-signs kill-switch webhooks with X-Killswitch-QES-Sig.</p>
          </article>
          <article className="card reveal-card" data-reveal style={{ ["--reveal-delay" as string]: "90ms" }}>
            <h3>Zero private keys</h3>
            <p className="muted">Read-only privacy. Killswitch watches public addresses and bot reports. It never asks for a private key, never holds funds, and never trades.</p>
          </article>
          <article className="card reveal-card" data-reveal style={{ ["--reveal-delay" as string]: "180ms" }}>
            <h3>Solana and Zcash payments</h3>
            <p className="muted">Pro and Max can be paid with Solana USDC or SOL, or with transparent Zcash (ZEC). The paying wallet signs a one-time confirmation before a plan turns on.</p>
          </article>
          <article className="card reveal-card" data-reveal style={{ ["--reveal-delay" as string]: "0ms" }}>
            <h3>Catch silent or lying bots</h3>
            <p className="muted">Heartbeats go stale on a timeout you set. Duplicate identical events inside the spam window get flagged so a looping bot cannot hide behind noise.</p>
          </article>
          <article className="card reveal-card" data-reveal style={{ ["--reveal-delay" as string]: "90ms" }}>
            <h3>Hard safety rules</h3>
            <p className="muted">Market-cap floors, max outflow caps, and custom checks. A critical breach arms the kill-switch and sends a signed webhook. Killswitch never stops a process itself.</p>
          </article>
          <article className="card reveal-card" data-reveal style={{ ["--reveal-delay" as string]: "180ms" }}>
            <h3>Read-only chain watch</h3>
            <p className="muted">Add a public address on any of the 10 live chains: Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, or Bitcoin. Run Check Now queries public endpoints for native balance, transaction count, and outgoing transfers.</p>
          </article>
        </section>

        <section className="section">
          <h2>2-minute quickstart</h2>
          <p className="muted">Create a bot, copy its token, and send a heartbeat. Full probe setup is on the docs page.</p>
          <div className="card" style={{ marginTop: 16 }}>
            <Quickstart />
          </div>
        </section>
      </main>
      <SiteFooter />
    </RevealRoot>
  );
}
