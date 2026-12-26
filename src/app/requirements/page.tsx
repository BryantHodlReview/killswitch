import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

export const metadata: Metadata = {
  title: "Requirements & Restrictions · Killswitch",
  description:
    "Killswitch 30-day free trial terms, anti-sharing rules, read-only security requirements, supported chains, billing, and disclaimers.",
};

export default function RequirementsPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap">
        <section className="hero">
          <div className="kicker">Requirements & Restrictions</div>
          <h1>Requirements & Restrictions · Killswitch</h1>
          <p className="lead">
            Read these terms before starting a 30-day free trial or paying for Pro or Max. Killswitch monitors public
            addresses and bot heartbeats. It never asks for private keys.
          </p>
        </section>

        <section className="section card">
          <h2>30-Day Free Trial Terms</h2>
          <ul className="list">
            <li>The trial is $0 for 30 days and includes 1 bot and 1 immutable wallet.</li>
            <li>One trial is allowed per wallet address and per email, permanently.</li>
            <li>Monitoring pauses automatically at day 30 unless the account upgrades to Pro ($9.99/mo) or Max ($19.99/mo).</li>
          </ul>
        </section>

        <section className="section card">
          <h2>Anti-Sharing & Single-Bot Restrictions</h2>
          <ul className="list">
            <li>A free trial slot is limited to 1 bot instance and 1 host.</li>
            <li>Do not share API tokens, proxy or multiplex sibling bots through one trial slot, or rotate wallets to evade limits.</li>
            <li>A SHARED_KEY_CONFLICT pauses the trial slot automatically until the account is upgraded.</li>
          </ul>
        </section>

        <section className="section card">
          <h2>Read-Only & Zero-Key Security Requirements</h2>
          <ul className="list">
            <li>Killswitch only monitors public on-chain addresses and bot heartbeats.</li>
            <li>Never submit private keys, seed phrases, exchange API secrets, or withdrawal credentials.</li>
          </ul>
        </section>

        <section className="section card">
          <h2>Supported Chains & Billing Requirements</h2>
          <ul className="list">
            <li>Live chains: Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin.</li>
            <li>Pro and Max are paid with Solana USDC or SOL, with paying-wallet Ed25519 signature confirmation, or with transparent Zcash (ZEC).</li>
            <li>Crypto payments are non-refundable once verified on-chain.</li>
          </ul>
        </section>

        <section className="section card">
          <h2>Independent Service & Disclaimers</h2>
          <ul className="list">
            <li>Killswitch is an independent monitoring tool with no official affiliation or partnership with any blockchain foundation or AI provider.</li>
            <li>The service is provided as is for operational visibility. It is not financial advice, legal advice, or a guaranteed security control.</li>
          </ul>
        </section>

        <p className="muted">
          Ready to start? <Link href="/signup">Create a trial account</Link> or read the <Link href="/docs">docs</Link>.
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
