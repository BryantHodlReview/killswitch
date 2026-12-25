# Killswitch

**Verify your bots. Don't trust them.**

Killswitch is an independent watchdog, rule checker, and signed kill-switch for AI agents and crypto trading bots. Bots (or the read-only probe) report in. Killswitch tracks Green / Warning / Down, evaluates hard rules, detects silent bots and duplicate-alert spam, watches public Solana and Base wallets read-only, and sends alerts plus an HMAC-SHA256 signed kill-switch webhook.

Killswitch never holds private keys, never trades, and never stops a process itself. Your receiver decides what a kill-switch signal means.

## Features

- Public landing page, docs, and a live sample-bot preview
- Email + password accounts with salted `scrypt` hashes and HTTP-only session cookies
- Per-user data isolation and a 1-click demo mode
- Free tier: monitor 1 bot
- `POST /api/v1/heartbeat` and `POST /api/v1/events` authenticated by a per-bot bearer token
- Stale-heartbeat DOWN detection, duplicate-event spam detection, and hard-rule evaluation
- Critical rule breaches arm the kill-switch and dispatch alerts
- Read-only Solana / Base wallet checks against public RPCs
- Alert webhooks in generic JSON, Telegram, or Discord format
- Signed kill-switch webhooks (`X-Killswitch-Signature`)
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
  -d '{"status":"ok","message":"alive"}'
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
