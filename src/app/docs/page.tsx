import { CopyButton } from "@/components/CopyButton";
import { Quickstart } from "@/components/Quickstart";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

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
            evaluates rules and can notify a kill-switch receiver you control.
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
  -d '{"status":"ok","checks":[{"rule":"mcap_floor","observed":18000,"op":">=","threshold":50000,"severity":"critical"}]}'`}</pre>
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
          <p className="muted">Copy <code>examples/probe_targets.example.json</code> to <code>probe_targets.local.json</code> and edit the hosts. Never commit real hostnames or tokens.</p>
        </section>

        <section className="section card">
          <h2>Kill-switch signatures</h2>
          <p className="muted">
            Kill-switch POSTs include <code>X-Killswitch-Timestamp</code> and <code>X-Killswitch-Signature: sha256=&lt;hex&gt;</code>.
            The signature is HMAC-SHA256 over <code>&lt;timestamp&gt;.&lt;raw body&gt;</code> using your dashboard secret.
            Reject stale timestamps and mismatched signatures.
          </p>
        </section>

        <section className="section card">
          <h2>Wallet watcher</h2>
          <p className="muted">
            In the dashboard, add a public Solana or Base address and a max-outflow cap, then press Run Check Now.
            Killswitch uses public RPC reads only: native balance plus recent outgoing transfers. SPL tokens, ERC-20
            transfers, and internal ETH transfers are not decoded.
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
