import { CopyButton } from "@/components/CopyButton";
import { Quickstart } from "@/components/Quickstart";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { SurveillanceRoadmap } from "@/components/SurveillanceRoadmap";
import Link from "next/link";
import { GITHUB_PROBE_URL, GITHUB_REPO_URL } from "@/lib/links";

const PROBE = `python3 agent/killswitch_probe.py \\
  --config probe_targets.local.json \\
  --killswitch-url "$KILLSWITCH_URL" \\
  --bot-token "$BOT_TOKEN"`;

export default function DocsPage() {
  return (
    <>
      <SiteHeader ctaHref="/app" ctaLabel="Open dashboard" />
      <main className="wrap">
        <section className="hero">
          <div className="kicker">Docs</div>
          <h1>Connect a bot in 2 minutes</h1>
          <p className="lead">
            Killswitch is an independent observer. Your bot, or the read-only probe, reports in. Killswitch
            evaluates rules and can notify a kill-switch receiver you control. Quantum Exposure Surveillance (QES)
            scans watched wallets read-only. Killswitch never asks for a private key.
          </p>
          <div className="hero-actions">
            <a href={GITHUB_REPO_URL} className="btn" target="_blank" rel="noopener noreferrer">
              Open Source on GitHub
            </a>
            <a href={GITHUB_PROBE_URL} className="btn btn-primary" target="_blank" rel="noopener noreferrer">
              View killswitch_probe.py
            </a>
          </div>
        </section>

        <section className="section card">
          <h2>Public QES Wallet Scanner</h2>
          <p className="muted">
            Anyone can run a live read-only Quantum Exposure Surveillance scan from the landing page with no account and
            no wallet connect. <code>POST /api/public/qes-scan</code> accepts a public address on any of the 10 live
            chains, blocks private keys and seed phrases with <code>SECRET_LEAK_BLOCKED</code>, and returns the real
            on-chain exposure tier. The result card can be copied or shared on X without posting the full address.
          </p>
        </section>

        <section className="section card">
          <h2>Live Public QES Threat Feed and Trust Badges</h2>
          <p className="muted">
            Each successful public QES scan records a masked summary. <code>GET /api/public/qes-feed</code> returns the
            newest entries and never includes a full wallet address. <code>GET /api/public/badge/demo.svg</code> and
            <code> GET /api/public/badge/&lt;botId&gt;.svg</code> return a public read-only SVG status badge.
          </p>
        </section>

        <section className="section card">
          <h2>Cross-Wallet Threat-Graph Correlation</h2>
          <p className="muted">
            Signed-in operators can run <code>POST /api/threat-graph/scan</code> to fetch real recent counterparties for
            watched wallets, then read the graph at <code>GET /api/threat-graph</code>. Shared external spenders grade
            ELEVATED. A flagged drainer, or a counterparty linked to a wallet that already hit a 35% drain-velocity event,
            grades CRITICAL. <code>POST /api/threat-graph/flag-counterparty</code> blocks leaked secrets, and
            <code> POST /api/threat-graph/trip-linked</code> pauses every bot attached to a CRITICAL or ELEVATED cluster
            and sends dual-signed kill-switch webhooks.
          </p>
        </section>

        <section className="section card">
          <h2>Telegram, Discord, and Auto-Trip Rules</h2>
          <p className="muted">
            Signed-in operators can save per-bot alert channels with <code>PUT /api/bots/&lt;botId&gt;/alerts</code> and
            read masked previews with <code>GET /api/bots/&lt;botId&gt;/alerts</code>. Discord webhook URLs must be HTTPS
            on discord.com or discordapp.com. Telegram messages are sent only to api.telegram.org. Raw webhook URLs and
            bot tokens are never returned after save. <code>POST /api/bots/&lt;botId&gt;/alerts/test</code> sends a test
            alert. <code>PUT /api/bots/&lt;botId&gt;/rules</code> sets heartbeat timeout, drain-velocity threshold, and
            which events automatically pause the bot.
          </p>
        </section>

        <section className="section card">
          <h2>Cybersecurity Suite</h2>
          <p className="muted">
            The live Cybersecurity Suite includes a secret-leak guard, a tamper-evident SHA-256 audit log, a drain-velocity
            radar, SSRF checks on webhook URLs, brute-force rate limits, and strict browser security headers.
            Heartbeats, bot names, and webhook settings that contain API keys, cloud keys, GitHub tokens, private keys, or
            seed phrases are rejected with <code>SECRET_LEAK_BLOCKED</code> and the secret value is not stored.
            Signed-in users can read recent audit events at <code>GET /api/audit</code> and verify the chain at
            <code> GET /api/audit/verify</code>.
          </p>
        </section>

        <section className="section card">
          <h2>Quantum Exposure Surveillance (QES)</h2>
          <p className="muted">
            QES runs an on-chain public-key exposure scan on watched wallets across 10 live chains: Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin.
            It raises a hot-wallet balance cap alert when an exposed wallet holds more than the cap you set.
            Kill-switch webhooks keep the HMAC-SHA256 signature and also send <code>X-Killswitch-QES-Sig</code>, a keyed
            SHA3-512 signature over the same timestamp and body. Wallet checks are read-only and use zero private keys.
            Pro and Max can be paid with Solana USDC or SOL, or with transparent Zcash (ZEC).
          </p>
        </section>

        <section className="section card">
          <h2>1. Create an account and a bot</h2>
          <p className="muted">Sign up, open the dashboard, and add a bot. Copy the bearer token, heartbeat URL, and events URL.</p>
        </section>

        <section className="section card">
          <h2>2. Send a heartbeat</h2>
          <Quickstart />
        </section>

        <section className="section card">
          <h2>3. Report events and hard-rule checks</h2>
          <pre>{`curl -X POST "$KILLSWITCH_URL/api/v1/events" \\
  -H "Authorization: Bearer $BOT_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"alert","message":"rpc timeout"}'

curl -X POST "$KILLSWITCH_URL/api/v1/heartbeat" \\
  -H "Authorization: Bearer $BOT_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"status":"ok","instance_id":"bot-1","install_id":"install-1","hostname":"bot-host","checks":[{"rule":"mcap_floor","observed":18000,"op":">=","threshold":50000,"severity":"critical"}]}'`}</pre>
          <p className="muted">A failed check with severity <code>critical</code> arms the bot kill-switch and sends a signed webhook.</p>
        </section>

        <section className="section card">
          <h2>4. Run the read-only probe</h2>
          <p className="muted">
            <code>agent/killswitch_probe.py</code> is a zero-dependency Python script. Every remote command is
            checked against a read-only allowlist. Writes, restarts, and unknown programs are refused.
          </p>
          <pre>{PROBE}</pre>
          <div style={{ marginTop: 10 }}>
            <CopyButton value={PROBE} label="Copy probe command" />
          </div>
          <p className="muted">
            Inspect or download the probe:{" "}
            <a href={GITHUB_PROBE_URL} target="_blank" rel="noopener noreferrer">
              agent/killswitch_probe.py
            </a>
            . Copy <code>examples/probe_targets.example.json</code> to <code>probe_targets.local.json</code> and edit the hosts. Never commit real hostnames or tokens.
          </p>
        </section>

        <section className="section card">
          <h2>Kill-switch signatures</h2>
          <p className="muted">
            Kill-switch POSTs include <code>X-Killswitch-Timestamp</code>, <code>X-Killswitch-Signature: sha256=&lt;hex&gt;</code>,
            and <code>X-Killswitch-QES-Sig: sha3-512=&lt;hex&gt;</code>.
            The first signature is HMAC-SHA256 over <code>&lt;timestamp&gt;.&lt;raw body&gt;</code> using your dashboard secret.
            The QES signature is a keyed SHA3-512 MAC over that same <code>&lt;timestamp&gt;.&lt;raw body&gt;</code> string and the same secret.
            Reject stale timestamps and mismatched signatures. Receivers that already check HMAC-SHA256 can keep doing so; the QES header is the additional dual-hash check.
          </p>
        </section>

        <section className="section card">
          <h2>Plans and payments</h2>
          <p className="muted">
            The 30-Day Free Trial ($0 for 30 days) monitors 1 bot and 1 immutable wallet. After day 30, monitoring pauses until you upgrade to Pro ($9.99/mo) or Max ($19.99/mo). Pro allows 5 bots, 5 wallets, and signed kill-switch webhooks.
            Max ($19.99/mo) is unlimited and adds priority webhook alerts. Pay on Solana to
            <code> 45UjpWHcnDCPjMsKvFnrpJ84vGKXYuVSB5VSuxXADbsG</code> with at least 9.99 USDC
            (mint <code>EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v</code>) or 0.065 SOL for Pro, or 19.99 USDC / 0.13 SOL
            for Max. You can also send transparent ZEC to
            <code> t1UVDJSqatQ7a7kUgu2uwqnJJ18tuMqv86x</code> worth at least $9.99 for Pro or $19.99 for Max, using a
            public ZEC-USD spot price. Paste the confirmed transaction id and the sending wallet in the dashboard Upgrade
            modal, then sign the one-time confirmation with that paying wallet. A copied public transaction cannot activate
            a plan. Each transaction can be redeemed once. Trial limits and anti-sharing rules are on the{" "}
            <Link href="/requirements">Requirements & Restrictions</Link> page.
          </p>
        </section>

        <SurveillanceRoadmap />

        <section className="section card">
          <h2>Wallet watcher</h2>
          <p className="muted">
            In the dashboard, add a public address on one of the 10 live chains and a max-outflow cap, then press Run Check Now.
            The live chains are Solana, Base, Ethereum, Arbitrum, World Chain (chain ID 480), BNB Chain (chain ID 56), Polygon (chain ID 137), Optimism (chain ID 10), Avalanche C-Chain (chain ID 43114), and Bitcoin.
            Killswitch uses public RPC or Bitcoin explorer reads only, with fallback endpoints if the first endpoint is unavailable: native balance, transaction count, and outgoing transfers. SPL tokens, ERC-20
            transfers, and internal native transfers are not decoded. Bitcoin balance is confirmed funded minus spent satoshis, and Bitcoin outflow is the confirmed spent amount.
            Each check also runs Quantum Exposure Surveillance. Solana addresses are marked pubkey-exposed because they are Ed25519 public keys. EVM addresses are hash-shielded while the outgoing transaction count is 0, and pubkey-exposed once that count is above 0. Taproot Bitcoin addresses are marked PUBKEY EXPOSED (Taproot / P2TR). Legacy, P2SH, and SegWit Bitcoin addresses are HASH-SHIELDED (0 spends) until a confirmed spend, then PUBKEY EXPOSED (spent output). Set a QES hot-wallet cap on the wallet. If an exposed wallet’s live balance is above that cap, the check stores a HIGH risk grade and raises an alert.
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
