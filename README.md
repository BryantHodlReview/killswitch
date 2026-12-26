[![Protected by Killswitch](https://killswitch.apps.grok.bot/api/public/badge/demo.svg)](https://killswitch.apps.grok.bot)

# Killswitch

**Verify your bots. Don't trust them.**

Public source: [https://github.com/BryantHodlReview/killswitch](https://github.com/BryantHodlReview/killswitch)

Killswitch is an independent watchdog, rule checker, and signed kill-switch for AI agents and crypto trading bots. Bots (or the read-only probe) report in. Killswitch tracks Green / Warning / Down, evaluates hard rules, detects silent bots and duplicate-alert spam, watches public Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin wallets read-only, and sends alerts plus an HMAC-SHA256 signed kill-switch webhook.

Killswitch never holds private keys, never trades, and never stops a process itself. Your receiver decides what a kill-switch signal means.

Paid plans are activated by sending USDC or SOL on Solana to `45UjpWHcnDCPjMsKvFnrpJ84vGKXYuVSB5VSuxXADbsG`, or transparent ZEC to `t1UVDJSqatQ7a7kUgu2uwqnJJ18tuMqv86x`, then pasting the confirmed transaction id and the sending wallet in the dashboard. The paying wallet must sign a one-time confirmation bound to the signed-in account. Pro requires at least 9.99 USDC (mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`), 0.065 SOL, or $9.99 of ZEC at a public spot price. Max requires at least 19.99 USDC, 0.13 SOL, or $19.99 of ZEC. Each payment lasts 30 days, and each transaction can be redeemed once.

## Killswitch v2.2

Shipped through v2.2 and live at [https://killswitch.apps.grok.bot](https://killswitch.apps.grok.bot):

- **v2.2 `/scan` free public Token & Contract Risk Scanner** — zero-signup scan of a Solana mint or an EVM contract (Ethereum, Base, Arbitrum, BNB Chain, Polygon, Optimism, Avalanche) using live DexScreener, RugCheck, and GoPlus data, graded LOW / MEDIUM / HIGH / CRITICAL, with missing upstream fields labeled unavailable instead of guessed (`/api/public/token-scan`)
- **v2.2 `/simulate` live Interactive Attack Simulator** — three labeled synthetic drills (wallet drain, secret leak, threat-graph correlation) run against the real Killswitch defense engine, including HMAC-SHA256 kill-switch signatures and SHA-256 audit hashes (`/api/public/simulate`)
- **v2.1 `/token` anti-scam verification hub** — official $KSW fair-launch details and contract-address verification, with no ROI or yield claims
- **v2.1 `/status` live security wall** — real server uptime, subsystem health, database status, and recorded public QES scan counts (`/api/public/status`)
- **v2.1 `/sdk` 3-line bot SDKs** — zero-dependency TypeScript (`agent/killswitch_sdk.ts`) and Python (`agent/killswitch_sdk.py`) drop-in SDKs with HMAC-SHA256 webhook verification and copy-paste starter templates
- **v2.0 Telegram & Discord alert channels** — instant per-bot alert channels with strict host allowlists and masked credential previews
- **v2.0 Custom Auto-Trip Rules** — per-bot heartbeat timeout, drain-velocity threshold, and auto-trip toggles that pause the bot, fire the signed kill-switch webhook plus Telegram/Discord alerts, and log to the audit chain
- **v1.9 Live Public QES Threat Feed** — real public QES scans, with addresses masked
- **v1.9 Embeddable SVG badges** — live "Protected by Killswitch" status shields for GitHub READMEs and bot dashboards
- **v1.8 Threat-Graph Correlation** — cross-wallet shared-spender blast radius, flagged counterparties, and linked kill-switch trips
- **v1.7 10-Chain Public QES Scanner** — read-only Quantum Exposure Surveillance across Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin, including the public zero-signup scanner and its shareable threat card
- **Drain Velocity Radar** — flags rapid balance drains
- **Key-Leak Guard** — secret-leak detection
- **SHA-256 hash-chained audit logs** — tamper-evident audit trail
- **100 passing tests**
- **MIT open-source probe** — zero-dependency read-only Python probe in `agent/killswitch_probe.py`

## Features

- Public landing page, docs, and a live sample-bot preview
- Email + password accounts with salted `scrypt` hashes and HTTP-only session cookies
- Per-user data isolation and a 1-click demo mode
- 30-Day Free Trial: 1 monitored bot + 1 immutable read-only wallet watcher, then Pro or Max to keep monitoring active
- Cybersecurity Suite: secret-leak guard, tamper-evident audit log, drain-velocity radar, SSRF checks, and rate limits
- Public zero-signup QES wallet scanner with a shareable threat card
- Cross-wallet threat-graph correlation with shared-spender blast radius, flagged counterparties, and linked kill-switch trips
- Live public QES threat feed with masked addresses, plus embeddable Protected by Killswitch SVG badges
- Instant Telegram and Discord alert channels with masked credential previews, plus per-bot custom auto-trip rules
- `/token` anti-scam verification hub, `/status` live security wall, and `/sdk` 3-line TypeScript and Python bot SDKs
- Free zero-signup `/scan` Token & Contract Risk Scanner for Solana and EVM contracts, plus the `/simulate` Interactive Attack Simulator
- Pro ($9.99/mo on Solana or Zcash): up to 5 bots, 5 wallets, and signed kill-switch webhooks
- Max ($19.99/mo on Solana or Zcash): unlimited bots and wallets, plus priority webhook alerts
- On-chain payment verification against public Solana RPC and Zcash explorers, with paying-wallet signatures and replay protection
- `POST /api/v1/heartbeat` and `POST /api/v1/events` authenticated by a per-bot bearer token
- Stale-heartbeat DOWN detection, duplicate-event spam detection, and hard-rule evaluation
- Critical rule breaches arm the kill-switch and dispatch alerts
- Read-only Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin wallet checks against public endpoints with fallbacks
- Alert webhooks in generic JSON, Telegram, or Discord format
- Signed kill-switch webhooks (`X-Killswitch-Signature` HMAC-SHA256 and `X-Killswitch-QES-Sig` keyed SHA3-512)
- Quantum Exposure Surveillance: pubkey exposure, hot-wallet caps, and LOW / ELEVATED / HIGH risk grades
- Zero-dependency read-only Python probe: `agent/killswitch_probe.py`

## Run locally

```bash
npm install
npm run dev
# open http://127.0.0.1:3000
```

Local development stores data in `.pglite/` (gitignored). The published app uses Postgres via `DATABASE_URL`.

## Heartbeat

```bash
curl -X POST "$KILLSWITCH_URL/api/v1/heartbeat" \
  -H "Authorization: Bearer $BOT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"ok","message":"alive","instance_id":"bot-1","install_id":"install-1","hostname":"bot-host"}'
```

## Probe agent

```bash
cp examples/probe_targets.example.json probe_targets.local.json
python3 agent/killswitch_probe.py --config probe_targets.local.json --dry-run
python3 agent/killswitch_probe.py \
  --config probe_targets.local.json \
  --killswitch-url "$KILLSWITCH_URL" \
  --bot-token "$BOT_TOKEN"
```

Every remote command is checked against a read-only allowlist. Writes, restarts, redirections, and unknown programs are refused.

## Tests

```bash
npm test
```

## Environment

See `.env.example`. Never commit secrets, private keys, bot tokens, or real hostnames.

## License

MIT
